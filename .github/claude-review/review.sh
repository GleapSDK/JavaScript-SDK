#!/usr/bin/env bash
# Reviews the pull request that lies in the current directory (pr/ and pr.diff, the base branch at
# the root) and writes the final review, one line of JSON, to the file named in the first argument.
#
# Three reviews by a cheap model run side by side. One alone finds about a third of the bugs, but
# each finds others, so together they find most. When any of them reports something, one more run
# checks it against the code and writes the review that counts, so a false alarm holds nothing up.
# When none does, there is nothing to check and the first review is the answer.
#
# Env: ANTHROPIC_BASE_URL and ANTHROPIC_AUTH_TOKEN (the model host), PROMPT_FILE (the reviewers' prompt).
# The model gets three tools that read files. It has no shell, no network and no GitHub token.
set -uo pipefail

out="${1:?the file for the final review}"
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
schema="$(jq -c . "$here/schema.json")"

# ask <name> <minutes> <args...>, the prompt on stdin: the answer goes to $work/<name>.json.
# Hooks are off: the repository's Stop hook is for sessions that change code. dontAsk makes
# allowedTools a strict list, and tools keeps the other tools' descriptions out of the prompt.
ask() {
  local name="$1" minutes="$2"
  shift 2
  timeout "${minutes}m" "${CLAUDE:-claude}" -p "$@" --max-turns 120 --permission-mode dontAsk \
    --setting-sources project --strict-mcp-config --settings '{"disableAllHooks":true}' \
    --tools "Read,Grep,Glob" --allowedTools "Read,Grep,Glob" \
    --disallowedTools "Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch,Read(//proc/**),Read(//home/runner/.claude/**)" \
    --json-schema "$schema" --output-format json > "$work/$name.raw" 2> "$work/$name.err"
  jq -ce 'select(.is_error | not) | .structured_output | select(type == "object")' "$work/$name.raw" > "$work/$name.json" 2> /dev/null \
    || rm -f "$work/$name.json"
}

# said <name>: one line for the log. The host's error text ("add credits") only shows here; anything
# that looks like a key is taken out.
said() {
  if [[ -f "$work/$1.json" ]]; then
    echo "$1: $(jq -r '"\(.verdict), \(.findings | length) finding(s)"' "$work/$1.json"), $(jq -r '"\(.num_turns) turns, \(.duration_ms / 1000 | floor) s"' "$work/$1.raw")"
  else
    # No answer at all (a broken install, a wrong flag): what it wrote to stderr.
    echo "$1 did not finish: $({ jq -er '.result // .subtype' "$work/$1.raw" 2> /dev/null || cat "$work/$1.err"; } | tr '\r\n' '  ' \
      | sed -E 's/sk-[A-Za-z0-9_-]+/[key]/g' | cut -c1-400)"
  fi
}

haiku=(--model anthropic/claude-haiku-5.5)
ask review-1 12 "${haiku[@]}" < "$PROMPT_FILE" &
ask review-2 12 "${haiku[@]}" < "$PROMPT_FILE" &
# One of them thinks longer: it finds other bugs than the two quick ones.
ask review-3 12 "${haiku[@]}" --effort high < "$PROMPT_FILE" &
wait
for n in 1 2 3; do said "review-$n"; done

reviews=("$work"/review-[123].json)
if [[ ! -f "${reviews[0]}" || "${#reviews[@]}" -lt 2 ]]; then
  echo "Fewer than two reviews finished, so there is no verdict."
  exit 1
fi

if jq -se 'all(.[]; .verdict == "pass" and (.findings | length) == 0 and all(.checks[]; .result != "issue"))' "${reviews[@]}" > /dev/null; then
  cp "${reviews[0]}" "$out"
  exit 0
fi

{
  cat "$here/check.md"
  printf '\n## The reviews\n\n'
  jq -s . "${reviews[@]}"
} | ask check 12 "${haiku[@]}" --effort high
said check
[[ -f "$work/check.json" ]] || exit 1
# A point it looked at and let go is no finding, but it sometimes still marks it as an issue. The
# verdict script would then request changes without saying which. A security point stays an issue.
jq -c 'if .verdict == "pass" and (.findings | length) == 0
  then .checks |= map(if .result == "issue" and .category != "security" then .result = "not_verified" else . end) else . end' "$work/check.json" > "$out"
