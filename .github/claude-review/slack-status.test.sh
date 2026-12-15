#!/usr/bin/env bash
# Tests slack-status.sh against a fake Slack (curl) and a fake `gh`.
# Run: bash .github/claude-review/slack-status.test.sh
set -u

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failed=0

mkdir -p "$work/bin"
# The fake Slack: conversations.history answers with $FAKE_DIR/history (a JSON array of messages,
# newest first); every write is logged as one line {method, body}. The webhook logs {method: "webhook"}.
cat > "$work/bin/curl" <<'FAKE'
#!/usr/bin/env bash
url="${!#}"
method="${url##*/}"
case "$url" in
  https://slack.com/api/auth.test)
    [[ "${FAKE_SLACK:-ok}" == "ok" ]] || { echo '{"ok": false, "error": "invalid_auth"}'; exit 0; }
    echo '{"ok": true, "bot_id": "B1"}' ;;
  https://slack.com/api/conversations.history)
    echo "$*" >> "$FAKE_DIR/reads"
    [[ "${FAKE_SLACK:-ok}" == "ok" ]] || { echo '{"ok": false, "error": "not_in_channel"}'; exit 0; }
    jq -n --slurpfile m "$FAKE_DIR/history" '{ok: true, messages: $m[0], response_metadata: {next_cursor: ""}}' ;;
  https://slack.com/api/*)
    jq -c --arg method "$method" '{method: $method, body: .}' >> "$FAKE_DIR/writes"
    if [[ "${FAKE_SLACK:-ok}" == "ok" && "${FAKE_FAIL_METHOD:-}" != "$method" ]]; then
      echo '{"ok": true, "ts": "999.000"}'
    else
      echo '{"ok": false, "error": "channel_not_found"}'
    fi ;;
  *)
    jq -c '{method: "webhook", body: .}' >> "$FAKE_DIR/writes" ;;
esac
FAKE
# The fake gh answers the compare call: FAKE_CONTAINED lists the merge commits the release contains,
# and the call fails for the ones in FAKE_COMPARE_FAILS.
cat > "$work/bin/gh" <<'FAKE'
#!/usr/bin/env bash
for arg in "$@"; do
  case "$arg" in
    repos/*/compare/*)
      base="${arg##*/compare/}"; base="${base%%...*}"
      case " ${FAKE_COMPARE_FAILS:-} " in *" $base "*) echo "gh: API rate limit exceeded (HTTP 403)" >&2; exit 1 ;; esac
      case " ${FAKE_CONTAINED:-} " in *" $base "*) echo ahead ;; *) echo diverged ;; esac
      exit 0 ;;
  esac
done
echo "fake gh: unexpected call: $*" >&2
exit 2
FAKE
chmod +x "$work/bin/curl" "$work/bin/gh"

pull() { # <merged true|false>
  jq -n --argjson merged "$1" '{number: 7, title: "Fix <b> & <!channel>", html_url: "https://github.com/GleapSDK/Server/pull/7",
    user: {login: "lukas"}, created_at: "2026-12-01T10:00:00Z", merged: $merged, merge_commit_sha: "m7"}'
}
message() { # <ts> <repo> <pr> <state> [merge sha] [bot id]
  jq -n --arg ts "$1" --arg repo "$2" --argjson pr "$3" --arg state "$4" --arg sha "${5:-}" --arg bot "${6:-B1}" \
    '{ts: $ts, text: "x", bot_id: $bot, metadata: {event_type: "claude_review", event_payload:
      {repo: $repo, pr: $pr, title: "T\($pr)", url: "https://github.com/GleapSDK/\($repo)/pull/\($pr)", author: "lukas", state: $state, merge_sha: $sha}}}'
}
history() { jq -n '$ARGS.positional' --jsonargs "$@" > "$FAKE_DIR/history"; }

# begin <case> [history messages...]; then run <args...>
begin() { export FAKE_DIR="$work/$1"; mkdir -p "$FAKE_DIR"; shift; history "$@"; : > "$FAKE_DIR/writes"; }
run() {
  PATH="$work/bin:$PATH" GH_REPO=GleapSDK/Server GH_TOKEN=x NOW=1796810000 \
    SLACK_BOT_TOKEN="${SLACK_BOT_TOKEN-xoxb-test}" SLACK_CHANNEL="${SLACK_CHANNEL-C1}" \
    SLACK_WEBHOOK_URL="${SLACK_WEBHOOK_URL-}" PULL_JSON="${PULL_JSON-$(pull false)}" \
    GITHUB_EVENT_PATH="${GITHUB_EVENT_PATH-}" \
    bash "$here/slack-status.sh" "$@" > "$FAKE_DIR/out" 2>&1
  echo $? > "$FAKE_DIR/exit"
}
expect() { # <description> <exit code> <jq filter over the array of writes>
  local name="${FAKE_DIR##*/}"
  if [[ "$(cat "$FAKE_DIR/exit")" == "$2" ]] && jq -e -s "$3" "$FAKE_DIR/writes" > /dev/null 2>&1; then
    echo "ok   - $name: $1"
  else
    echo "FAIL - $name: $1"
    echo "       exit=$(cat "$FAKE_DIR/exit") writes=$(cat "$FAKE_DIR/writes")"
    sed 's/^/       /' "$FAKE_DIR/out"
    failed=1
  fi
}

# --- set ------------------------------------------------------------------------------------

begin first
run set --quiet reviewing "🔎" "Reviewing"
expect "the first status is a new message with the state in its metadata" 0 \
  'length == 1 and .[0].method == "chat.postMessage" and .[0].body.channel == "C1"
   and .[0].body.metadata.event_payload == {repo: "Server", pr: 7, title: "Fix <b> & <!channel>", url: "https://github.com/GleapSDK/Server/pull/7", author: "lukas", state: "reviewing", merge_sha: ""}
   and (.[0].body.text | startswith("🔎 *Reviewing* · <https://github.com/GleapSDK/Server/pull/7|Server #7: Fix &lt;b&gt; &amp; &lt;!channel&gt;> · by lukas · <!date^1796810000^"))'

begin quiet-edit "$(message 100.1 Server 7 reviewing)" "$(message 90.1 Server 8 reviewing)" "$(message 80.1 Frontend 7 reviewing)"
run set --quiet approved "✅" "Approved" "Merges once the required checks pass."
expect "a quiet change edits this PR's message in place" 0 \
  'length == 1 and .[0].method == "chat.update" and .[0].body.ts == "100.1"
   and .[0].body.metadata.event_payload.state == "approved" and (.[0].body.text | endswith("\n→ Merges once the required checks pass."))'

begin attention "$(message 100.1 Server 7 reviewing)"
RUN_URL=https://github.com/run/1 run set fix_needed "🔴" "Fix needed" "lukas: fix it." "Two <bugs>."
expect "a change somebody has to act on is posted anew and the old message removed" 0 \
  'length == 2 and .[0].method == "chat.postMessage" and .[1] == {method: "chat.delete", body: {channel: "C1", ts: "100.1"}}
   and (.[0].body.text | endswith("\n> Two &lt;bugs&gt;.\n→ lukas: fix it. <https://github.com/run/1|Run log>"))'

begin newest-wins "$(message 100.1 Server 7 fix_needed)" "$(message 50.1 Server 7 reviewing)"
run set --quiet reviewing "🔎" "Reviewing"
expect "of two messages for a PR the newest is the one that moves" 0 'length == 1 and .[0].body.ts == "100.1"'

begin post-fails "$(message 100.1 Server 7 reviewing)"
FAKE_FAIL_METHOD=chat.postMessage run set fix_needed "🔴" "Fix needed"
expect "a failed post fails the call and keeps the old message" 1 'length == 1 and .[0].method == "chat.postMessage"'

begin merged-stays "$(message 100.1 Server 7 merged m7)"
run set --quiet approved "✅" "Approved"
expect "a late review result does not take a merged PR back" 0 'length == 0'

begin merged
PULL_JSON="$(pull true)" run set --quiet merged "🟣" "Merged" "Deploys once master passes CI."
expect "a merge records the merge commit, with or without an earlier message" 0 \
  'length == 1 and .[0].method == "chat.postMessage" and .[0].body.metadata.event_payload.merge_sha == "m7"'

begin merged-reposts "$(message 100.1 Server 7 approved)"
PULL_JSON="$(pull true)" run set --quiet merged "🟣" "Merged"
expect "a merge is posted anew even when quiet, so the message is as old as the merge" 0 \
  'length == 2 and .[0].method == "chat.postMessage" and .[0].body.metadata.event_payload.state == "merged"
   and .[1] == {method: "chat.delete", body: {channel: "C1", ts: "100.1"}}'

begin foreign "$(message 100.1 Server 7 merged m7 B2)"
run set --quiet reviewing "🔎" "Reviewing"
expect "a message another app posted with the same metadata is not this PR's message" 0 \
  'length == 1 and .[0].method == "chat.postMessage"'

begin event-file
jq -n --argjson pr "$(pull false)" '{action: "opened", pull_request: $pr}' > "$FAKE_DIR/event.json"
PULL_JSON="" GITHUB_EVENT_PATH="$FAKE_DIR/event.json" run set --quiet reviewing "🔎" "Reviewing"
expect "without PULL_JSON the pull request is read from the event file" 0 \
  'length == 1 and .[0].body.metadata.event_payload.pr == 7 and .[0].body.metadata.event_payload.author == "lukas"'

begin existing-only
run set --quiet --existing closed "⚪" "Closed"
expect "--existing posts no first message" 0 'length == 0'

begin if-state "$(message 100.1 Server 7 approved)"
run set --quiet --if-state approved held "🟡" "Waiting for a merge"
expect "--if-state changes a message that is in that state" 0 \
  'length == 1 and .[0].method == "chat.update" and .[0].body.metadata.event_payload.state == "held"'

begin if-state-other "$(message 100.1 Server 7 fix_needed)"
run set --quiet --if-state approved held "🟡" "Waiting for a merge"
expect "and leaves one in another state, or none at all, alone" 0 'length == 0'

begin slack-down "$(message 100.1 Server 7 reviewing)"
FAKE_SLACK=down run set --quiet approved "✅" "Approved"
expect "an unreadable channel fails the call and writes nothing" 1 'length == 0'

begin webhook
SLACK_BOT_TOKEN="" SLACK_WEBHOOK_URL=https://hooks.slack.test/x run set fix_needed "🔴" "Fix needed" "lukas: fix it." "Two bugs."
expect "without the bot the webhook gets what somebody has to act on, as before" 0 \
  'length == 1 and .[0].method == "webhook" and .[0].body == {text: "🔴 *Fix needed* · <https://github.com/GleapSDK/Server/pull/7|Server #7: Fix &lt;b&gt; &amp; &lt;!channel&gt;> · by lukas\n> Two bugs.\n→ lukas: fix it."}'

begin webhook-quiet
SLACK_BOT_TOKEN="" SLACK_WEBHOOK_URL=https://hooks.slack.test/x run set --quiet approved "✅" "Approved"
expect "and nothing for a quiet change" 0 'length == 0'

begin nothing-configured
SLACK_BOT_TOKEN="" run set fix_needed "🔴" "Fix needed"
expect "without bot and webhook nothing is sent" 0 'length == 0'

# --- ship -----------------------------------------------------------------------------------

begin ship "$(message 100.1 Server 7 merged m7)" "$(message 90.1 Server 8 merged m8)" "$(message 80.1 Server 9 approved)" \
  "$(message 70.1 Frontend 7 merged m7)" "$(message 60.1 Server 5 deployed m5)" "$(message 50.1 Server 6 deploy_failed m6)"
FAKE_CONTAINED="m7 m6 m5" run ship --quiet abc deployed "🚀" "Deployed"
expect "a release marks the merged PRs it contains, of this repository, that were still waiting" 0 \
  'length == 2 and all(.[]; .method == "chat.update" and .body.metadata.event_payload.state == "deployed")
   and (map(.body.ts) | sort) == ["100.1", "50.1"]
   and (.[0].body.text | startswith("🚀 *Deployed* · <https://github.com/GleapSDK/Server/pull/7|Server #7: T7> · by lukas · <!date^"))
   and .[0].body.metadata.event_payload.merge_sha == "m7"'

begin ship-failed "$(message 100.1 Server 7 merged m7)" "$(message 90.1 Server 8 deploy_failed m8)"
FAKE_CONTAINED="m7 m8" RUN_URL=https://github.com/run/2 run ship abc deploy_failed "⚠️" "Merged, not deployed" "The deploy failed."
expect "a failed release reposts what is new to it and leaves what already says so" 0 \
  'length == 2 and .[0].method == "chat.postMessage" and .[0].body.metadata.event_payload.pr == 7
   and (.[0].body.text | endswith("\n→ The deploy failed. <https://github.com/run/2|Run log>")) and .[1].method == "chat.delete"'

begin ship-compare-fails "$(message 100.1 Server 7 merged m7)" "$(message 90.1 Server 8 merged m8)"
FAKE_CONTAINED="m7 m8" FAKE_COMPARE_FAILS="m7" run ship --quiet abc deployed "🚀" "Deployed"
expect "a failed compare fails the call, and the other PRs are still marked" 1 \
  'length == 1 and .[0].body.metadata.event_payload.pr == 8'

begin ship-no-bot "$(message 100.1 Server 7 merged m7)"
SLACK_BOT_TOKEN="" FAKE_CONTAINED="m7" run ship --quiet abc deployed "🚀" "Deployed"
expect "without the bot a release changes nothing" 0 'length == 0'

exit "$failed"
