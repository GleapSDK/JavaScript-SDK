#!/usr/bin/env bash
# Keeps one Slack message per pull request in the review channel and moves it along: reviewing,
# approved, merged, deployed, or whatever it waits for. Runs no model and reads no PR code.
#
#   slack-status.sh set [--quiet] [--existing] [--if-state <state>] <state> <icon> <headline> [what to do] [quote]
#     The message of one pull request. Env: GH_REPO, and the pull request as the API gives it in
#     PULL_JSON, or else the one of the workflow's event (GITHUB_EVENT_PATH).
#     --quiet     nobody has to act: the message is edited in place. Without it the message is
#                 posted anew and the old one deleted, because an edit marks nothing unread.
#                 "merged" is posted anew as well: `ship` looks back from the merge, and an edit
#                 keeps the time of the first post, which can be weeks before it.
#     --existing  only change a message that is there; never post the first one.
#     --if-state  only change a message that is in this state now.
#
#   slack-status.sh ship [--quiet] <sha> <state> <icon> <headline> [what to do]
#     Every merged pull request of this repository whose merge commit is contained in <sha> and
#     that is not marked deployed yet. Env: GH_REPO, GH_TOKEN (contents: read).
#
# Env for both: SLACK_BOT_TOKEN (chat:write and channels:history, or groups:history in a private
# channel) and SLACK_CHANNEL (the channel's id). Optional: RUN_URL (linked as the run log on
# messages somebody has to act on), NOW (epoch seconds, for the tests).
# Without the token, SLACK_WEBHOOK_URL gets `set` messages that are not --quiet as plain new
# messages, which is what the channel got before the bot existed.
#
# The state lives in the message's metadata, so nothing is stored on the pull request. Once a
# message says merged, `set` only changes it to another state from MERGED_STATES: a late review
# result must not take a merged PR back to "approved".
set -euo pipefail

EVENT=claude_review
# After the merge: waiting for the deploy, or the deploy went wrong, or it is live.
PENDING_STATES='["merged","deploy_failed","held_back"]'
MERGED_STATES='["merged","deploy_failed","held_back","deployed"]'
now="${NOW:-$(date +%s)}"

mode="${1:-}"
shift || true
quiet=no
existing_only=no
only_from=""
while [[ "${1:-}" == --* ]]; do
  case "$1" in
    --quiet) quiet=yes ;;
    --existing) existing_only=yes ;;
    --if-state) shift; only_from="${1:?--if-state needs a state}" ;;
    *) echo "slack-status: unknown option $1" >&2; exit 2 ;;
  esac
  shift
done

have_bot() { [[ -n "${SLACK_BOT_TOKEN:-}" && -n "${SLACK_CHANNEL:-}" ]]; }

auth() { printf 'header = "Authorization: Bearer %s"\n' "$SLACK_BOT_TOKEN"; }

# answer <method>: Slack answers 200 with ok: false; that is a failure here.
answer() {
  local body
  body="$(cat)"
  if ! jq -e '.ok == true' <<< "$body" > /dev/null 2>&1; then
    echo "Slack $1 failed: $(jq -r '.error // "unreadable answer"' <<< "$body" 2> /dev/null || echo unreadable)" >&2
    return 1
  fi
  printf '%s\n' "$body"
}

# slack_get <method> <key=value>...
slack_get() {
  local method="$1" args=() pair
  shift
  for pair in "$@"; do args+=(--data-urlencode "$pair"); done
  curl -sS --fail --max-time 15 --get -K <(auth) ${args[@]+"${args[@]}"} "https://slack.com/api/$method" | answer "$method"
}

# slack_post <method>, the JSON body on stdin.
slack_post() {
  curl -sS --fail --max-time 15 -K <(auth) -H 'Content-Type: application/json; charset=utf-8' \
    --data-binary @- "https://slack.com/api/$1" | answer "$1"
}

# messages <oldest epoch>: this bot's status messages since then, one JSON object per line, newest
# first. At most 15 pages of 200 messages; an older message is simply posted anew.
# Only what this token posted counts: anyone in the channel can post a message with the same metadata.
messages() {
  local cursor="" page pages=0 self
  self="$(slack_get auth.test | jq -r '.bot_id // ""')" || return 1
  [[ -n "$self" ]] || { echo "Slack auth.test names no bot; SLACK_BOT_TOKEN must be a bot token." >&2; return 1; }
  while :; do
    page="$(slack_get conversations.history "channel=$SLACK_CHANNEL" "oldest=$1" limit=200 \
      include_all_metadata=true ${cursor:+"cursor=$cursor"})" || return 1
    jq -c --arg event "$EVENT" --arg self "$self" \
      '.messages[] | select(.bot_id == $self and .metadata.event_type == $event)' <<< "$page"
    cursor="$(jq -r '.response_metadata.next_cursor // ""' <<< "$page")"
    pages=$((pages + 1))
    [[ -n "$cursor" && "$pages" -lt 15 ]] || break
  done
}

# text <payload> <icon> <headline> <what to do> <quote> <run url>
text() {
  jq -rn --argjson p "$1" --arg icon "$2" --arg headline "$3" --arg action "$4" --arg quote "$5" \
    --arg run "$6" --arg now "$now" '
    # Slack reads <...> as links and mentions; titles and outcomes are written by others.
    def esc: gsub("&"; "&amp;") | gsub("<"; "&lt;") | gsub(">"; "&gt;") | gsub("[\r\n]+"; " ");
    [
      "\($icon) *\($headline | esc)* · <\($p.url)|\($p.repo | esc) #\($p.pr): \($p.title | esc)> · by \($p.author | esc)",
      (if $quote == "" then empty else "> " + ($quote | esc) end),
      ([(if $action == "" then empty else $action | esc end),
        (if $run == "" then empty else "<\($run)|Run log>" end)]
        | if length == 0 then empty else "→ " + join(" ") end)
    ] | join("\n")'
}

# stamp <text>: the time of the change, in the reader's time zone. An edit keeps the message's
# own time, so without this a "Deployed" would look as old as its "Reviewing".
stamp() {
  jq -rn --arg text "$1" --arg now "$now" '
    ($text | split("\n")) as $lines
    | ([$lines[0] + " · <!date^\($now)^{date_short_pretty} {time}|\($now | tonumber | todate)>"] + $lines[1:])
    | join("\n")'
}

# write <payload> <text> <old ts or ""> <edit in place yes|no>
write() {
  local body
  body="$(jq -n --arg channel "$SLACK_CHANNEL" --arg text "$(stamp "$2")" --arg event "$EVENT" --argjson p "$1" \
    '{channel: $channel, text: $text, unfurl_links: false, unfurl_media: false,
      metadata: {event_type: $event, event_payload: $p}}')"
  if [[ -n "$3" && "$4" == "yes" ]]; then
    jq --arg ts "$3" '. + {ts: $ts}' <<< "$body" | slack_post chat.update > /dev/null || return 1
    return 0
  fi
  slack_post chat.postMessage <<< "$body" > /dev/null || return 1
  # The new message is up; a leftover old one is only a duplicate.
  if [[ -n "$3" ]]; then
    jq -n --arg channel "$SLACK_CHANNEL" --arg ts "$3" '{channel: $channel, ts: $ts}' \
      | slack_post chat.delete > /dev/null || echo "The earlier Slack message could not be removed." >&2
  fi
}

set_one() {
  local state="${1:?state}" icon="${2:?icon}" headline="${3:?headline}" action="${4:-}" quote="${5:-}"
  local pull payload old old_state run="" oldest created in_place="$quiet"
  # The event file, not an env variable: a long description can make the pull request larger than
  # one variable may be.
  pull="${PULL_JSON:-$(jq -c .pull_request "${GITHUB_EVENT_PATH:?PULL_JSON or GITHUB_EVENT_PATH}")}"
  payload="$(jq -c --arg repo "${GH_REPO##*/}" --arg state "$state" '
    {repo: $repo, pr: .number, title: .title, url: .html_url, author: .user.login, state: $state,
     merge_sha: (if .merged then (.merge_commit_sha // "") else "" end)}' <<< "$pull")"
  if [[ "$state" == "merged" ]]; then in_place=no; fi
  if [[ "$quiet" == "no" ]]; then run="${RUN_URL:-}"; fi

  if ! have_bot; then
    [[ "$quiet" == "no" && -n "${SLACK_WEBHOOK_URL:-}" ]] || return 0
    jq -n --arg text "$(text "$payload" "$icon" "$headline" "$action" "$quote" "$run")" '{text: $text}' \
      | curl -sS --fail --max-time 10 -H 'Content-Type: application/json' --data-binary @- \
          "$SLACK_WEBHOOK_URL" > /dev/null
    return
  fi

  # No message of this PR is older than the PR; 30 days bounds the search for a long-lived one.
  created="$(jq -r '.created_at // "" | if . == "" then 0 else fromdateiso8601 end' <<< "$pull")"
  oldest=$((now - 30 * 86400))
  if [[ "$created" -gt "$oldest" ]]; then oldest=$((created - 60)); fi
  # Newest first, so the first match is the current message.
  old="$(messages "$oldest" | jq -cs --argjson p "$payload" \
    'map(select(.metadata.event_payload.repo == $p.repo and .metadata.event_payload.pr == $p.pr)) | .[0] // empty')"
  old_state="$(jq -r '.metadata.event_payload.state // ""' <<< "${old:-null}")"

  if jq -e --arg s "$old_state" 'index($s) != null' <<< "$MERGED_STATES" > /dev/null \
    && ! jq -e --arg s "$state" 'index($s) != null' <<< "$MERGED_STATES" > /dev/null; then
    echo "The Slack message already says $old_state; leaving it."
    return 0
  fi
  if [[ -z "$old" && "$existing_only" == "yes" ]]; then return 0; fi
  if [[ -n "$only_from" && "$old_state" != "$only_from" ]]; then return 0; fi
  write "$payload" "$(text "$payload" "$icon" "$headline" "$action" "$quote" "$run")" \
    "$(jq -r '.ts // ""' <<< "${old:-null}")" "$in_place"
  echo "Slack: #$(jq -r .pr <<< "$payload") is $state."
}

ship() {
  local sha="${1:?sha}" state="${2:?state}" icon="${3:?icon}" headline="${4:?headline}" action="${5:-}"
  local run="" waiting message payload merge_sha relation failed=0
  have_bot || return 0
  if [[ "$quiet" == "no" ]]; then run="${RUN_URL:-}"; fi
  # Two weeks since the merge, which is when its message was posted: a merge that old without a
  # deploy is not waiting for this one.
  waiting="$(messages "$((now - 14 * 86400))" | jq -c --arg repo "${GH_REPO##*/}" --arg state "$state" \
    --argjson pending "$PENDING_STATES" '
    select(.metadata.event_payload.repo == $repo)
    | select(.metadata.event_payload.state as $s | ($pending | index($s)) != null and $s != $state)')"
  while IFS= read -r message; do
    [[ -n "$message" ]] || continue
    merge_sha="$(jq -r '.metadata.event_payload.merge_sha // ""' <<< "$message")"
    [[ -n "$merge_sha" ]] || continue
    # ahead or identical: the released commit contains the merge. A call that failed is not a "no".
    if ! relation="$(gh api "repos/$GH_REPO/compare/$merge_sha...$sha" --jq .status)"; then
      echo "Could not compare $merge_sha with $sha; #$(jq -r '.metadata.event_payload.pr' <<< "$message") keeps its message." >&2
      failed=1
      continue
    fi
    [[ "$relation" == "ahead" || "$relation" == "identical" ]] || continue
    payload="$(jq -c --arg state "$state" '.metadata.event_payload + {state: $state}' <<< "$message")"
    if write "$payload" "$(text "$payload" "$icon" "$headline" "$action" "" "$run")" \
      "$(jq -r .ts <<< "$message")" "$quiet"; then
      echo "Slack: #$(jq -r .pr <<< "$payload") is $state."
    else
      failed=1
    fi
  done <<< "$waiting"
  return "$failed"
}

case "$mode" in
  set) set_one "$@" ;;
  ship) ship "$@" ;;
  *) echo "usage: slack-status.sh set|ship ..." >&2; exit 2 ;;
esac
