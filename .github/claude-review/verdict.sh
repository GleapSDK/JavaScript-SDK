#!/usr/bin/env bash
# Turns the reviewer's JSON verdict into one pull request review, merges what is clean and tells
# Slack about the rest. Runs no model and holds no model API key: the model never has a token that
# can approve or merge.
#
# Env: VERDICT_JSON, PR_NUMBER, REVIEWED_SHA, GH_REPO, GH_TOKEN.
# Optional: SKIP_REVIEW=on (the PR carries SKIP_LABEL: no review ran, approve and merge it like a
# clean pass), AUTO_MERGE=on (merge a clean pass), HOLD_LABEL (default no-auto-merge),
# BOT_LOGINS (the reviewer's logins, space-separated), and Slack as slack-status.sh reads it:
# SLACK_BOT_TOKEN with SLACK_CHANNEL, or SLACK_WEBHOOK_URL, which only hears about reviews that
# need a person. The required-checks file names the checks a merge waits for.
# Anything it cannot read as a clear verdict posts nothing, so the PR waits for a person.
set -euo pipefail

pr="repos/$GH_REPO/pulls/$PR_NUMBER"

# status <state> <attention|quiet> <icon> <headline> <what to do> [quote]: moves this PR's message
# in the review channel (slack-status.sh). attention: the PR did not merge by itself, so the
# headline says what it waits for and the last line who does what. quiet: nobody has to act.
# The quote defaults to the verdict's outcome; "-" leaves it out.
# A failed post never fails the review.
status() {
  [[ -n "${pull:-}" ]] || pull="$(gh api "$pr")" || return 0
  local quote="${6:-}" flag=()
  if [[ -z "$quote" ]]; then quote="$(jq -r .outcome <<< "$VERDICT_JSON")"; fi
  if [[ "$quote" == "-" ]]; then quote=""; fi
  if [[ "$2" == "quiet" ]]; then flag=(--quiet); fi
  PULL_JSON="$pull" bash "$(dirname "$0")/slack-status.sh" set ${flag[@]+"${flag[@]}"} "$1" "$3" "$4" "$5" "$quote" \
    || echo "The Slack message could not be sent."
}

# counted <n> <word>: "1 finding", "3 findings".
counted() { if [[ "$1" -eq 1 ]]; then echo "1 $2"; else echo "$1 $2s"; fi; }

skip="${SKIP_REVIEW:-}"
if [[ "$skip" == "on" ]]; then
  VERDICT_JSON="$(jq -n --arg label "${SKIP_LABEL:-skip-review}" '{verdict: "pass", findings: [], not_verified: [],
    outcome: "No review ran, because the pull request carries the `\($label)` label.",
    checks: [{category: "logic", subject: "", result: "not_verified", note: ""}]}')"
fi

valid='type == "object"
  and (.verdict == "pass" or .verdict == "fail")
  and (.outcome | type == "string")
  and (.checks | type == "array" and length > 0)
  and all(.checks[]; (.category | type == "string") and (.subject | type == "string")
    and (.result == "ok" or .result == "issue" or .result == "not_verified") and (.note | type == "string"))
  and (.not_verified | type == "array" and all(.[]; type == "string"))
  and ((.notes // []) | type == "array" and all(.[]; (.file | type == "string")
    and (.line | type == "number") and (.title | type == "string") and (.detail | type == "string")))
  and (.findings | type == "array")
  and all(.findings[]; (.file | type == "string") and (.line | type == "number")
    and (.title | type == "string") and (.failure_scenario | type == "string"))'
if ! jq -e "$valid" <<< "${VERDICT_JSON:-}" > /dev/null 2>&1; then
  echo "No readable verdict; posting nothing."
  status failed attention "⚠️" "Review failed" "Nothing was posted on the PR. Re-run the review or review it by hand." "-"
  exit 0
fi

# A key the model was talked into printing must not end up in a review.
if grep -qE 'sk-(or|ant)-' <<< "$VERDICT_JSON"; then
  echo "The answer contains what looks like an OpenRouter or Anthropic key; posting nothing."
  status failed attention "⚠️" "Review failed" "Nothing was posted on the PR. Re-run the review or review it by hand." "-"
  exit 0
fi

pull="$(gh api "$pr")"
head="$(jq -r .head.sha <<< "$pull")"
if [[ "$head" != "$REVIEWED_SHA" ]]; then
  echo "The PR moved from $REVIEWED_SHA to $head; the run for the new commit reviews it."
  exit 0
fi
# An approval given on a PR into another branch would still count after the PR is retargeted.
if [[ "$(jq -r .base.ref <<< "$pull")" != "$(jq -r .base.repo.default_branch <<< "$pull")" ]]; then
  echo "The PR does not target the default branch; posting nothing."
  exit 0
fi

# A pass that still lists findings, or marks a check as an issue, contradicts itself and must not approve.
if jq -e '.verdict == "pass" and (.findings | length) == 0 and all(.checks[]; .result != "issue")' \
  <<< "$VERDICT_JSON" > /dev/null; then
  event=APPROVE
else
  event=REQUEST_CHANGES
fi

# Paths whose change takes effect for every later PR or on merge: CI, this reviewer, Claude's
# instructions, code ownership, and what the repository lists in protected-paths.
protected_patterns() {
  printf '%s\n' '^\.github/' '(^|/)CODEOWNERS$' '^\.claude/' '(^|/)(CLAUDE|CLAUDE\.local|AGENTS)\.md$'
  local extra="${PROTECTED_PATHS_FILE:-$(dirname "$0")/protected-paths}"
  [[ -e "$extra" ]] || return 0
  # Comments and blank lines go. grep ends with 1 when nothing is left, which is fine; anything
  # higher means the file could not be read, and that fails this function.
  grep -vE '^[[:space:]]*(#|$)' "$extra" || [[ $? -eq 1 ]]
}

note=""
if [[ "$event" == "APPROVE" && "$skip" != "on" ]] \
  && ! jq -e 'any(.checks[]; .category == "logic" and .result == "ok")' <<< "$VERDICT_JSON" > /dev/null; then
  event=COMMENT
  note="The review did not check the logic of the change, so a person has to approve this PR."
fi
if [[ "$event" == "APPROVE" ]]; then
  # One line per file: the path and, for a rename, the old path. Both count.
  files="$(gh api "$pr/files" --paginate --jq '.[] | [.filename, (.previous_filename // "")] | @tsv')"
  listed="$(grep -c . <<< "$files" || true)"
  changed="$(jq -r .changed_files <<< "$pull")"
  if [[ "$listed" != "$changed" || "$changed" -ge 3000 ]]; then
    # The API lists at most 3000 files, so a protected path could hide past the cut.
    event=COMMENT
    note="The list of changed files is incomplete, so a person has to approve this PR."
  else
    # grep: 0 = a protected path changed, 1 = none did, anything else = a pattern it cannot compile.
    # A list that cannot be read or compiled must hold the approval back, not let it through.
    matched=0
    if patterns="$(protected_patterns 2> /dev/null)"; then
      tr '\t' '\n' <<< "$files" | grep -E -f <(printf '%s\n' "$patterns") > /dev/null 2>&1 || matched=$?
    else
      matched=2
    fi
    if [[ "$matched" -eq 0 ]]; then
      event=COMMENT
      note="This PR changes CI, the reviewer, Claude's instructions or another protected path, so a person has to approve it."
    elif [[ "$matched" -ne 1 ]]; then
      event=COMMENT
      note="The protected paths could not be checked (protected-paths is unreadable or has a broken pattern), so a person has to approve this PR."
    fi
  fi
fi

# What follows an approval. A pass on an unflagged PR merges by itself, with or without notes.
hold_label="${HOLD_LABEL:-no-auto-merge}"
merge=no
merge_line=""
if [[ "$event" == "APPROVE" && "${AUTO_MERGE:-}" == "on" ]]; then
  if jq -e --arg label "$hold_label" 'any(.labels[]?; .name == $label)' <<< "$pull" > /dev/null; then
    merge_line="Not merged automatically because the PR carries the \`$hold_label\` label."
  else
    merge=yes
    merge_line="Merges automatically once the required checks pass."
  fi
fi

# The review body: the outcome, a table of what was checked, then what could not be verified.
# What the PR is about is in its description and is not repeated here.
# post <with inline comments: true|false>
post() {
  jq -n --argjson v "$VERDICT_JSON" --arg event "$event" --arg sha "$REVIEWED_SHA" --arg note "$note" \
    --arg merge_line "$merge_line" --arg skip "$skip" --argjson inline "$1" '
    def cell: gsub("[\r\n]+"; " ") | gsub("\\|"; "\\|");
    def titled: (.[0:1] | ascii_upcase) + (.[1:] | gsub("[-_]"; " "));
    {APPROVE: "✅ Claude review: approved",
     REQUEST_CHANGES: "❌ Claude review: changes requested",
     COMMENT: "💬 Claude review: no bug found, needs a person"}[$event] as $reviewed
    | (if $skip == "on" then "⏭️ Review skipped" else $reviewed end) as $title
    | {ok: "✅", issue: "❌", not_verified: "❔"} as $icon
    | ($v.checks | map("| \($icon[.result]) | **\(.category | titled | cell)** | \(.subject | cell) | \(.note | cell) |")
        | join("\n")) as $rows
    | ($v.findings | map("- `\(.file):\(.line)` **\(.title)**: \(.failure_scenario)") | join("\n")) as $list
    | [
        "## " + $title,
        ($v.outcome | cell),
        (if $note == "" then empty else "> " + $note end),
        (if $merge_line == "" then empty else $merge_line end),
        (if $skip == "on" then empty
         else "### What was checked\n\n| | Area | Checked | Result |\n|---|---|---|---|\n" + $rows end),
        (if ($v.findings | length) == 0 then empty
         elif $inline then "### Findings\n\n\($v.findings | length) finding(s), as comments on the lines."
         else "### Findings\n\n" + $list end),
        # Remarks on best practice. Shown, capped, and never part of the verdict.
        (($v.notes // [])[0:2] as $notes
         | if ($notes | length) == 0 then empty
           else "### Notes (not blocking)\n\n"
             + ($notes | map("- `\(.file | cell):\(.line)` **\(.title | cell)**: \(.detail | cell)") | join("\n")) end),
        (if ($v.not_verified | length) == 0 then empty
         else "### Not verified\n\n" + ($v.not_verified | map("- " + cell) | join("\n")) end)
      ] | join("\n\n") as $body
    | {commit_id: $sha, event: $event, body: $body}
    + (if $inline and ($v.findings | length) > 0 then {
        comments: ($v.findings | map({
          path: .file, line: .line, side: "RIGHT",
          body: ("**\(.title)**\n\n\(.failure_scenario)")
        }))
      } else {} end)' \
    | gh api -X POST "$pr/reviews" --input -
}

# GitHub rejects the whole review when one comment names a line outside the diff.
if ! posted="$(post true)"; then
  echo "Inline comments were rejected; posting the findings in the review body."
  posted="$(post false)"
fi
echo "Posted $event."

# dismiss <review id> <message>
dismiss() { gh api -X PUT "$pr/reviews/$1/dismissals" -f event=DISMISS -f message="$2" > /dev/null; }

# The PR can change while this runs, and the run for the new commit may already have taken the
# bot's older reviews back. So read the PR again and act on what is true now.
pull="$(gh api "$pr")"
if [[ "$(jq -r .head.sha <<< "$pull")" != "$REVIEWED_SHA" ]]; then
  echo "The PR moved while the review was posted; the run for the new commit reviews it."
  if [[ "$event" == "APPROVE" ]]; then
    dismiss "$(jq -r .id <<< "$posted")" "New commits arrived while this review was posted."
  fi
  exit 0
fi
# A comment does not replace an earlier approval by the same reviewer. One that is still standing
# would let a PR that needs a person merge without one.
if [[ "$event" == "COMMENT" ]]; then
  gh api "$pr/reviews" --paginate --jq '.[] | select(.state == "APPROVED") | [.id, .user.login] | @tsv' \
    | while IFS=$'\t' read -r id login; do
        case " ${BOT_LOGINS:-} " in *" $login "*) dismiss "$id" "This PR needs a person's approval." ;; esac
      done
fi

held() { jq -e --arg label "$hold_label" 'any(.labels[]?; .name == $label)' <<< "$pull" > /dev/null; }

# required_checks: this repository's checks, one name per line in the required-checks file.
required_checks() {
  local file="${REQUIRED_CHECKS_FILE:-$(dirname "$0")/required-checks}"
  [[ -f "$file" ]] || return 1
  grep -vE '^[[:space:]]*(#|$)' "$file"
}

# branch_requires_checks: true when the base branch requires every one of them. GitHub's
# auto-merge waits for required checks only: without this it would merge with CI running or red.
branch_requires_checks() {
  local names required name
  names="$(required_checks)" || return 1
  required="$(gh api "repos/$GH_REPO/branches/$(jq -r .base.ref <<< "$pull")" \
    --jq '.protection.required_status_checks | select(.enforcement_level != "off") | .contexts[]')" || return 1
  while IFS= read -r name; do
    grep -qxF -- "$name" <<< "$required" || return 1
  done <<< "$names"
}

# checks_passed: true when each of them finished well on the reviewed commit. A skipped job counts,
# as it does for GitHub; a check that has not started or is not there does not.
checks_passed() {
  local names runs name
  names="$(required_checks)" || return 1
  runs="$(gh api "repos/$GH_REPO/commits/$REVIEWED_SHA/check-runs" --paginate \
    --jq '.check_runs[] | [.name, .status, (.conclusion // "")] | @tsv')" || return 1
  while IFS= read -r name; do
    grep -qE -- "^$(printf '%s' "$name" | sed 's/[][\.*^$()+?{}|]/\\&/g')"$'\t'"completed"$'\t'"(success|skipped)$" <<< "$runs" || return 1
  done <<< "$names"
}

not_merged() { # <reason>
  echo "Not merged automatically: $1"
  status not_merged attention "⚠️" "Approved, but not merged" "$1 Merge it by hand once the checks are green."
}

# The label keeps a clean PR from merging: a person merges it when they want it live.
waits_for_label() {
  status held quiet "🟡" "Waiting for a merge" "Approved. It carries the $hold_label label, so merge it by hand." "-"
}

if [[ "$merge" == "yes" ]] && held; then
  echo "The $hold_label label was added in the meantime; not merging."
  waits_for_label
elif [[ "$merge" == "yes" ]]; then
  # Tied to the reviewed commit: if the PR moved, GitHub refuses instead of merging unseen code.
  enable='mutation($id: ID!, $sha: GitObjectID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, mergeMethod: MERGE, expectedHeadOid: $sha}) { clientMutationId } }'
  disable='mutation($id: ID!) { disablePullRequestAutoMerge(input: {pullRequestId: $id}) { clientMutationId } }'
  node="$(jq -r .node_id <<< "$pull")"
  headline="Approved"
  if [[ "$skip" == "on" ]]; then headline="Merging without a review"; fi
  if ! branch_requires_checks; then
    not_merged "The base branch does not require this repository's checks ($(required_checks 2> /dev/null | paste -sd ' ' - || true)), so nothing would wait for CI."
  # Said before the merge is set up: it can follow within seconds, and its "Merged" has to be the
  # later of the two messages.
  elif status approved quiet "✅" "$headline" "Merges once the required checks pass." "-"
    refusal="$(gh api graphql -f query="$enable" -f id="$node" -f sha="$REVIEWED_SHA" 2>&1 > /dev/null)"; then
    echo "Auto-merge is on."
    # The label may have landed in the last second; its own job could have run before this.
    pull="$(gh api "$pr")"
    if held; then
      gh api graphql -f query="$disable" -f id="$node" > /dev/null
      echo "The $hold_label label was added in the meantime; auto-merge is off again."
      waits_for_label
    fi
  # GitHub refuses auto-merge when it sees nothing left to wait for ("clean status"), which with
  # required checks means they passed. The checks are still read here before merging now.
  elif grep -qi "clean status" <<< "$refusal" && checks_passed \
    && gh api -X PUT "$pr/merge" -f sha="$REVIEWED_SHA" -f merge_method=merge > /dev/null 2>&1; then
    echo "Merged."
  else
    refusal="${refusal#gh: }"
    not_merged "GitHub refused the merge (${refusal:-no reason given})."
  fi
elif [[ "$event" == "REQUEST_CHANGES" ]]; then
  findings_count="$(jq '.findings | length' <<< "$VERDICT_JSON")"
  what="what the review found"
  if [[ "$findings_count" -gt 0 ]]; then what="the $(counted "$findings_count" finding)"; fi
  status fix_needed attention "🔴" "Fix needed" "$(jq -r .user.login <<< "$pull"): fix $what and push. It is re-reviewed automatically."
elif [[ "$event" == "COMMENT" ]]; then
  status needs_person attention "🟠" "Waiting for an approval" "$note"
elif [[ "$event" == "APPROVE" ]] && held; then
  waits_for_label
elif [[ "$event" == "APPROVE" ]]; then
  # No App to merge with: the approval stands and a person merges.
  status approved quiet "✅" "Approved" "Merge it once the checks are green." "-"
fi
