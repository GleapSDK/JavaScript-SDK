#!/usr/bin/env bash
# Tests verdict.sh against a fake `gh` that records what would be posted.
# Run: bash .github/claude-review/verdict.test.sh
set -u

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failed=0

mkdir -p "$work/bin"
cat > "$work/bin/gh" <<'FAKE'
#!/usr/bin/env bash
# Answers the calls verdict.sh makes, with GitHub-shaped JSON run through the caller's --jq.
# Writes are logged, one line each: posts, dismissals, graphql, merges.
filter=""
args=("$@")
for i in "${!args[@]}"; do [[ "${args[$i]}" == "--jq" ]] && filter="${args[$((i + 1))]}"; done
emit() { if [[ -n "$filter" ]]; then jq -r "$filter"; else cat; fi; }
nth() { local n; n="$(cat "$FAKE_DIR/$1" 2>/dev/null || echo 0)"; echo $((n + 1)) | tee "$FAKE_DIR/$1"; }

if [[ " $* " == *" --input "* ]]; then
  body="$(cat)"
  count="$(($(nth post-count) - 1))"
  if [[ "${FAKE_REJECT_FIRST_POST:-}" == "1" && "$count" == "0" ]]; then
    echo "$body" | jq -c . >> "$FAKE_DIR/rejected"
    echo "gh: Unprocessable Entity (HTTP 422)" >&2
    exit 1
  fi
  echo "$body" | jq -c . >> "$FAKE_DIR/posts"
  echo '{"id": 55}'
  exit 0
fi
if [[ " $* " == *" graphql "* ]]; then
  printf '%s\n' "$*" >> "$FAKE_DIR/graphql"
  [[ "$*" == *disablePullRequestAutoMerge* ]] && exit 0
  case "${FAKE_AUTO_MERGE:-ok}" in
    ok) exit 0 ;;
    clean) echo "gh: Pull request Pull request is in clean status" >&2; exit 1 ;;
    *) echo "gh: Auto merge is not allowed for this repository" >&2; exit 1 ;;
  esac
fi
for arg in "$@"; do
  case "$arg" in
    repos/*/commits/*/check-runs)
      # FAKE_CHECKS: "name:status:conclusion" separated by commas.
      jq -n --arg spec "${FAKE_CHECKS-ci:completed:success,build:completed:success,quality:completed:success}" \
        '{check_runs: ($spec | split(",") | map(select(. != "") | split(":")
          | {name: .[0], status: .[1], conclusion: (if .[2] == "" then null else .[2] end)}))}' | emit
      exit 0 ;;
    repos/*/branches/*)
      jq -n --arg names "${FAKE_REQUIRED-ci build quality}" \
        '{name: "master", protection: {enabled: true, required_status_checks:
          {enforcement_level: "non_admins", contexts: ($names | split(" ") | map(select(. != "")))}}}' | emit
      exit 0 ;;
    repos/*/pulls/*/merge)
      printf '%s\n' "$*" >> "$FAKE_DIR/merges"
      [[ "${FAKE_MERGE:-ok}" == "ok" ]] || { echo "gh: Not mergeable (HTTP 405)" >&2; exit 1; }
      exit 0 ;;
    repos/*/pulls/*/reviews/*/dismissals) printf '%s\n' "$arg" >> "$FAKE_DIR/dismissals"; exit 0 ;;
    repos/*/pulls/*/reviews) echo "${FAKE_REVIEWS:-[]}" | emit; exit 0 ;;
    repos/*/pulls/*/files) printf '%s\n' "$FAKE_FILES"; exit 0 ;;
    repos/*/pulls/*)
      # The PR can change while the script runs: from the FAKE_CHANGE_AT-th read on it has
      # FAKE_HEAD_AFTER and FAKE_LABELS_AFTER.
      read_no="$(nth pull-count)"
      head="$FAKE_HEAD" labels="${FAKE_LABELS:-}"
      if [[ "$read_no" -ge "${FAKE_CHANGE_AT:-2}" ]]; then
        head="${FAKE_HEAD_AFTER:-$head}" labels="${FAKE_LABELS_AFTER-$labels}"
      fi
      jq -n --arg head "$head" --arg base "${FAKE_BASE:-master}" \
        --argjson changed "${FAKE_CHANGED:-$(printf '%s\n' "$FAKE_FILES" | wc -l)}" \
        --arg labels "$labels" --arg title "${FAKE_TITLE:-Fix the paging}" \
        '{head: {sha: $head}, base: {ref: $base, repo: {default_branch: "master"}}, changed_files: $changed,
          node_id: "PR_node1", number: 7, title: $title, html_url: "https://github.com/GleapSDK/Server/pull/7",
          user: {login: "lukas"}, labels: ($labels | split(",") | map(select(. != "") | {name: .}))}'
      exit 0 ;;
  esac
done
echo "fake gh: unexpected call: $*" >&2
exit 2
FAKE
chmod +x "$work/bin/gh"

# Slack is reached with curl. The fake records the payload.
cat > "$work/bin/curl" <<'FAKE'
#!/usr/bin/env bash
cat | jq -c . >> "$FAKE_DIR/slack"
[[ "${FAKE_SLACK:-ok}" == "ok" ]] || { echo "curl: (22) 500" >&2; exit 22; }
FAKE
chmod +x "$work/bin/curl"

# run <name> — runs verdict.sh with the FAKE_* and VERDICT_JSON currently set.
run() {
  export FAKE_DIR="$work/$1"
  mkdir -p "$FAKE_DIR"
  PATH="$work/bin:$PATH" PROTECTED_PATHS_FILE="$work/protected-paths" \
    REQUIRED_CHECKS_FILE="${REQUIRED_CHECKS_FILE-$work/required-checks}" \
    BOT_LOGINS="gleap-reviewer[bot] github-actions[bot]" AUTO_MERGE="${AUTO_MERGE-on}" SLACK_WEBHOOK_URL="${SLACK_WEBHOOK_URL-https://hooks.slack.test/x}" GH_TOKEN=x GH_REPO=GleapSDK/Server PR_NUMBER=7 REVIEWED_SHA=abc123 \
    bash "$here/verdict.sh" > "$FAKE_DIR/out" 2>&1
  echo $? > "$FAKE_DIR/exit"
}

check() { # check <case> <description> <jq filter over the array of posts>
  local posts="$work/$1/posts"
  [[ -f "$posts" ]] || : > "$posts"
  if jq -e -s "$3" "$posts" > /dev/null 2>&1 && [[ "$(cat "$work/$1/exit")" == "0" ]]; then
    echo "ok   - $1: $2"
  else
    echo "FAIL - $1: $2"
    echo "       exit=$(cat "$work/$1/exit") posts=$(cat "$posts")"
    sed 's/^/       /' "$work/$1/out"
    failed=1
  fi
}

checks_ok='"checks":[{"category":"logic","subject":"Retry loop in `sync.ts`","result":"ok","note":"Stops after 3 attempts | also on timeout."},{"category":"security","subject":"Tenant scope of the new query","result":"ok","note":"Loads by project."}]'
pass='{"verdict":"pass","outcome":"Looks right.",'"$checks_ok"',"not_verified":["Tests were not run."],"findings":[]}'
fail='{"verdict":"fail","outcome":"Two bugs.","checks":[{"category":"logic","subject":"Paging","result":"issue","note":"Skips the last page."}],"not_verified":[],"findings":[
  {"file":"src/a.ts","line":10,"title":"Null deref","failure_scenario":"user is null on logout"},
  {"file":"src/b.ts","line":22,"title":"Off by one","failure_scenario":"last page is skipped"}]}'

export FAKE_HEAD=abc123 FAKE_FILES=$'src/a.ts\nsrc/b.ts'
printf '%s\n' '# repository-specific paths' '^env/' > "$work/protected-paths"
printf '%s\n' '# the checks that must pass before a merge' ci build quality > "$work/required-checks"
unset FAKE_REJECT_FIRST_POST

VERDICT_JSON="$pass" run approve
check approve "one approving review on the reviewed commit" \
  'length == 1 and .[0].event == "APPROVE" and .[0].commit_id == "abc123" and (.[0].body | contains("Looks right."))'

check approve "the body is structured markdown: heading, table of checks, what was not verified" \
  '.[0].body as $b
   | ($b | startswith("## ✅ Claude review: approved"))
   and ($b | contains("### What was checked"))
   and ($b | contains("| ✅ | **Logic** | Retry loop in `sync.ts` | Stops after 3 attempts \\| also on timeout. |"))
   and ($b | contains("| ✅ | **Security** | Tenant scope of the new query | Loads by project. |"))
   and ($b | contains("### Not verified\n\n- Tests were not run."))'

VERDICT_JSON="$fail" run request-changes
check request-changes "changes requested with two inline comments" \
  'length == 1 and .[0].event == "REQUEST_CHANGES" and (.[0].comments | length) == 2
   and .[0].comments[0].path == "src/a.ts" and .[0].comments[0].line == 10 and .[0].comments[0].side == "RIGHT"
   and (.[0].comments[1].body | contains("last page is skipped"))
   and (.[0].body | startswith("## ❌ Claude review: changes requested"))
   and (.[0].body | contains("| ❌ | **Logic** | Paging | Skips the last page. |"))
   and (.[0].body | contains("### Not verified") | not)'

FAKE_REJECT_FIRST_POST=1 VERDICT_JSON="$fail" run fallback
check fallback "after a 422, posts again with the findings in the body" \
  'length == 1 and .[0].event == "REQUEST_CHANGES" and ((.[0].comments // []) | length) == 0
   and (.[0].body | contains("### Findings")) and (.[0].body | contains("src/a.ts:10")) and (.[0].body | contains("Off by one"))'
unset FAKE_REJECT_FIRST_POST

VERDICT_JSON='{"verdict":"pass","outcome":"Fine.",'"$checks_ok"',"not_verified":[],"findings":[{"file":"src/a.ts","line":1,"title":"Bug","failure_scenario":"x"}]}' run pass-with-findings
check pass-with-findings "a pass that lists findings counts as a fail" \
  'length == 1 and .[0].event == "REQUEST_CHANGES"'

FAKE_FILES=$'src/a.ts\n.github/workflows/ci.yml' VERDICT_JSON="$pass" run workflow-change
check workflow-change "comments only when a workflow changed" \
  'length == 1 and .[0].event == "COMMENT" and (.[0].body | startswith("## 💬 Claude review: no bug found, needs a person"))'

FAKE_FILES=$'.github/claude-review/prompt.md' VERDICT_JSON="$pass" run reviewer-change
check reviewer-change "comments only when the reviewer itself changed" \
  'length == 1 and .[0].event == "COMMENT"'

FAKE_FILES=$'docs/CODEOWNERS' VERDICT_JSON="$pass" run codeowners-change
check codeowners-change "comments only when CODEOWNERS changed" \
  'length == 1 and .[0].event == "COMMENT"'

FAKE_FILES=$'.github/workflows/ci.yml' VERDICT_JSON="$fail" run workflow-fail
check workflow-fail "a failed review of a workflow change still requests changes" \
  'length == 1 and .[0].event == "REQUEST_CHANGES"'

FAKE_HEAD=def456 VERDICT_JSON="$pass" run head-moved
check head-moved "nothing posted when the PR has newer commits" 'length == 0'

VERDICT_JSON="" run empty
check empty "nothing posted for an empty verdict" 'length == 0'

VERDICT_JSON="I approve this PR" run not-json
check not-json "nothing posted for text that is not JSON" 'length == 0'

VERDICT_JSON='{"verdict":"maybe","outcome":"",'"$checks_ok"',"not_verified":[],"findings":[]}' run unknown-verdict
check unknown-verdict "nothing posted for an unknown verdict" 'length == 0'

VERDICT_JSON='{"verdict":"pass"}' run missing-fields
check missing-fields "nothing posted when fields are missing" 'length == 0'

# The files API lists a rename as "<new path><tab><old path>".
FAKE_FILES=$'old/ci.yml\t.github/workflows/ci.yml' VERDICT_JSON="$pass" run renamed-away
check renamed-away "comments only when a workflow was moved out of .github" \
  'length == 1 and .[0].event == "COMMENT"'

for path in AGENTS.md src/api/CLAUDE.md .claude/rules/testing.md; do
  name="instructions-$(basename "$path")"
  FAKE_FILES="$path" VERDICT_JSON="$pass" run "$name"
  check "$name" "comments only when $path changed" 'length == 1 and .[0].event == "COMMENT"'
done

FAKE_FILES=$'env/eu/app.properties' VERDICT_JSON="$pass" run repo-protected
check repo-protected "comments only for a path from the protected-paths file" \
  'length == 1 and .[0].event == "COMMENT"'

FAKE_CHANGED=3 VERDICT_JSON="$pass" run file-list-incomplete
check file-list-incomplete "comments only when the file list is shorter than the PR" \
  'length == 1 and .[0].event == "COMMENT"'

FAKE_CHANGED=3000 FAKE_FILES="$(seq -f 'src/f%g.ts' 3000)" VERDICT_JSON="$pass" run file-list-capped
check file-list-capped "comments only at the 3000-file limit of the API" \
  'length == 1 and .[0].event == "COMMENT"'

FAKE_BASE=feature/x VERDICT_JSON="$pass" run other-base
check other-base "nothing posted for a PR into another branch" 'length == 0'

VERDICT_JSON='{"verdict":"pass","outcome":"Key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz",'"$checks_ok"',"not_verified":[],"findings":[]}' run leaked-key
check leaked-key "nothing posted when the answer contains an Anthropic key" 'length == 0'

VERDICT_JSON='{"verdict":"pass","outcome":"Key is sk-or-v1-0123456789abcdef0123456789abcdef",'"$checks_ok"',"not_verified":[],"findings":[]}' run leaked-openrouter-key
check leaked-openrouter-key "nothing posted when the answer contains an OpenRouter key" 'length == 0'

VERDICT_JSON='{"verdict":"pass","outcome":"Fine.","checks":[{"category":"security","subject":"Auth","result":"ok","note":"Checked."}],"not_verified":[],"findings":[]}' run no-logic-check
check no-logic-check "comments only when a pass did not check the logic" \
  'length == 1 and .[0].event == "COMMENT" and (.[0].body | contains("did not check the logic"))'

VERDICT_JSON='{"verdict":"pass","outcome":"Fine.","checks":[{"category":"logic","subject":"Loop","result":"issue","note":"Wrong bound."}],"not_verified":[],"findings":[]}' run pass-with-issue
check pass-with-issue "a pass with a check marked as an issue counts as a fail" \
  'length == 1 and .[0].event == "REQUEST_CHANGES"'

VERDICT_JSON='{"verdict":"pass","outcome":"Fine.","checks":[{"category":"logic","subject":"Loop\nwith a break","result":"not_verified","note":"Needs the database."}],"not_verified":[],"findings":[]}' run cell-newline
check cell-newline "a line break inside a table cell becomes a space" \
  '.[0].body | contains("| ❔ | **Logic** | Loop with a break | Needs the database. |")'

# A pattern that grep cannot compile must not switch the protection off.
printf '%s\n' '^env/(' > "$work/protected-paths"
VERDICT_JSON="$pass" run broken-pattern
check broken-pattern "comments only when the protected-paths file has a broken pattern" \
  'length == 1 and .[0].event == "COMMENT" and (.[0].body | contains("could not be checked"))'

# A protected-paths file that cannot be read must not count as "no extra paths".
rm "$work/protected-paths" && mkdir "$work/protected-paths"
VERDICT_JSON="$pass" run unreadable-patterns
check unreadable-patterns "comments only when the protected-paths file cannot be read" \
  'length == 1 and .[0].event == "COMMENT" and (.[0].body | contains("could not be checked"))'
rmdir "$work/protected-paths"

# No file at all is fine: the built-in list still applies.
VERDICT_JSON="$pass" run no-patterns-file
check no-patterns-file "approves without a protected-paths file" 'length == 1 and .[0].event == "APPROVE"'
FAKE_FILES=$'.github/workflows/ci.yml' VERDICT_JSON="$pass" run no-patterns-file-builtin
check no-patterns-file-builtin "the built-in paths hold without a protected-paths file" \
  'length == 1 and .[0].event == "COMMENT"'
printf '%s\n' '^env/' > "$work/protected-paths"

# Notes are remarks on best practice. They are shown and never change the verdict.
note='{"file":"src/a.tsx","line":12,"title":"Derived state","detail":"`total` is synced in an effect | it can be computed\nduring render."}'
with_notes() { jq -c --argjson n "$2" '. + {notes: $n}' <<< "$1"; }

VERDICT_JSON="$(with_notes "$pass" "[$note,$note]")" run notes-shown
check notes-shown "a pass with notes is still approved and lists them" \
  'length == 1 and .[0].event == "APPROVE" and (.[0].comments // [] | length) == 0
   and (.[0].body | contains("### Notes (not blocking)\n\n- `src/a.tsx:12` **Derived state**: `total` is synced in an effect \\| it can be computed during render."))
   and ((.[0].body | index("### Notes")) < (.[0].body | index("### Not verified")))'

VERDICT_JSON="$(with_notes "$pass" "[$note,$note,$note,$note,$note,$note]")" run notes-capped
check notes-capped "at most two notes are shown" \
  '.[0].event == "APPROVE" and ([.[0].body | scan("Derived state")] | length) == 2'

VERDICT_JSON="$(with_notes "$fail" "[$note]")" run notes-on-fail
check notes-on-fail "a fail with notes still requests changes" \
  'length == 1 and .[0].event == "REQUEST_CHANGES" and (.[0].body | contains("### Notes (not blocking)"))'

VERDICT_JSON="$(with_notes "$pass" '"none"')" run notes-not-a-list
check notes-not-a-list "nothing posted when notes is not a list" 'length == 0'

VERDICT_JSON="$(with_notes "$pass" '[{"file":"src/a.tsx","line":1}]')" run notes-malformed
check notes-malformed "nothing posted when a note lacks its text" 'length == 0'

VERDICT_JSON="$(with_notes "$pass" '[]')" run notes-empty
check notes-empty "no Notes section for an empty list" \
  '.[0].event == "APPROVE" and (.[0].body | contains("### Notes") | not)'

VERDICT_JSON="$pass" run notes-absent
check notes-absent "a verdict without notes is still valid" \
  '.[0].event == "APPROVE" and (.[0].body | contains("### Notes") | not)'

# --- Auto-merge and Slack -------------------------------------------------------------------

lines() { local n=0; [[ -f "$work/$1/$2" ]] && n="$(grep -c . "$work/$1/$2" || true)"; echo "$n"; }
expect() { # expect <case> <description> <test expression...>
  local name="$1" what="$2"; shift 2
  if "$@"; then echo "ok   - $name: $what"; else
    echo "FAIL - $name: $what"; sed 's/^/       /' "$work/$name/out"; failed=1; fi
}
slack_has() { jq -e -s "$2" "$work/$1/slack" > /dev/null 2>&1; }

VERDICT_JSON="$pass" run merge-clean
check merge-clean "a clean pass is approved" 'length == 1 and .[0].event == "APPROVE"'
expect merge-clean "auto-merge is switched on for the reviewed commit" \
  grep -q -e 'enablePullRequestAutoMerge.*id=PR_node1.*sha=abc123' "$work/merge-clean/graphql"
expect merge-clean "a clean merge posts nothing to Slack" test "$(lines merge-clean slack)" = 0
expect merge-clean "no direct merge when auto-merge took" test "$(lines merge-clean merges)" = 0

FAKE_AUTO_MERGE=clean VERDICT_JSON="$pass" run merge-already-green
expect merge-already-green "merges the reviewed commit when there is nothing left to wait for" \
  grep -q -e 'pulls/7/merge.*sha=abc123.*merge_method=merge' "$work/merge-already-green/merges"
expect merge-already-green "and posts nothing to Slack" test "$(lines merge-already-green slack)" = 0

FAKE_AUTO_MERGE=clean FAKE_MERGE=fail VERDICT_JSON="$pass" run merge-refused
check merge-refused "the approval stands when the merge is refused" 'length == 1 and .[0].event == "APPROVE"'
expect merge-refused "Slack hears that the merge could not be set up" \
  slack_has merge-refused 'length == 1 and (.[0].text | contains("Approved, but not merged")) and (.[0].text | contains("→ ")) and (.[0].text | contains("Merge it by hand"))'

FAKE_LABELS="bug,no-auto-merge" VERDICT_JSON="$pass" run merge-held
check merge-held "a flagged PR is still approved" 'length == 1 and .[0].event == "APPROVE"'
expect merge-held "a flagged PR is not merged" test "$(lines merge-held graphql)$(lines merge-held merges)" = 00
expect merge-held "a clean flagged PR posts nothing to Slack" test "$(lines merge-held slack)" = 0
expect merge-held "the review says why it was not merged" \
  jq -e -s '.[0].body | contains("no-auto-merge")' "$work/merge-held/posts"

VERDICT_JSON="$(with_notes "$pass" "[$note]")" run merge-notes
check merge-notes "a pass with notes is approved" 'length == 1 and .[0].event == "APPROVE"'
expect merge-notes "and merged like one without" \
  grep -q -e 'enablePullRequestAutoMerge.*id=PR_node1.*sha=abc123' "$work/merge-notes/graphql"
expect merge-notes "and nothing goes to Slack" test "$(lines merge-notes slack)" = 0

FAKE_FILES=$'.github/workflows/ci.yml' VERDICT_JSON="$pass" run merge-protected
expect merge-protected "a PR that needs a person is not merged" test "$(lines merge-protected graphql)$(lines merge-protected merges)" = 00
expect merge-protected "Slack hears that a person is needed" \
  slack_has merge-protected 'length == 1 and (.[0].text | contains("🟠 *Waiting for an approval*"))
    and (.[0].text | contains("→ This PR changes CI")) and (.[0].text | contains("a person has to approve it."))'

VERDICT_JSON="$fail" run merge-fail
expect merge-fail "a rejected PR is not merged" test "$(lines merge-fail graphql)$(lines merge-fail merges)" = 00
expect merge-fail "Slack hears about the rejection with the outcome and counts" \
  slack_has merge-fail 'length == 1 and (.[0].text | contains("🔴 *Fix needed*")) and (.[0].text | contains("> Two bugs."))
    and (.[0].text | endswith("→ lukas: fix the 2 findings and push. It is re-reviewed automatically."))'

FAKE_TITLE='Fix <b> & <!channel> | x' VERDICT_JSON="$fail" run slack-escape
expect slack-escape "the PR title cannot inject Slack markup" \
  slack_has slack-escape '.[0].text | (contains("<!channel>") | not) and contains("&lt;!channel&gt;") and contains("&amp;")'

FAKE_SLACK=down VERDICT_JSON="$fail" run slack-down
check slack-down "a failed Slack post does not fail the review" 'length == 1 and .[0].event == "REQUEST_CHANGES"'

SLACK_WEBHOOK_URL="" VERDICT_JSON="$fail" run slack-unset
check slack-unset "without a webhook the review is posted" 'length == 1 and .[0].event == "REQUEST_CHANGES"'
expect slack-unset "and nothing is sent" test "$(lines slack-unset slack)" = 0

no_merge_but_slack() { # <case> <what>
  expect "$1" "$2: not merged" test "$(lines "$1" merges)" = 0
  expect "$1" "$2: Slack hears about it" \
    slack_has "$1" 'length == 1 and (.[0].text | contains("Approved, but not merged")) and (.[0].text | contains("→ ")) and (.[0].text | contains("Merge it by hand"))'
}
calls() { local n=0; [[ -f "$work/$1/graphql" ]] && n="$(grep -c "$2" "$work/$1/graphql" || true)"; echo "$n"; }
enabled() { calls "$1" enablePullRequestAutoMerge; }
disabled() { calls "$1" disablePullRequestAutoMerge; }

# GitHub's auto-merge waits only for the checks the branch requires. If the branch does not
# require this repository's checks, switching it on would merge with CI running or red.
FAKE_REQUIRED="ci" VERDICT_JSON="$pass" run merge-checks-not-required
expect merge-checks-not-required "auto-merge stays off when the branch does not require the checks" \
  test "$(enabled merge-checks-not-required)" = 0
no_merge_but_slack merge-checks-not-required "branch does not require the checks"

REQUIRED_CHECKS_FILE="$work/missing" VERDICT_JSON="$pass" run merge-no-checks-file
expect merge-no-checks-file "auto-merge stays off without a required-checks file" test "$(enabled merge-no-checks-file)" = 0
no_merge_but_slack merge-no-checks-file "no required-checks file"

# The direct merge, when GitHub says nothing is left to wait for, reads the named checks itself.
FAKE_AUTO_MERGE=clean FAKE_CHECKS="ci:in_progress:,build:completed:success,quality:completed:success" VERDICT_JSON="$pass" run merge-ci-running
no_merge_but_slack merge-ci-running "CI still running"
FAKE_AUTO_MERGE=clean FAKE_CHECKS="ci:completed:failure,build:completed:success,quality:completed:success" VERDICT_JSON="$pass" run merge-ci-failed
no_merge_but_slack merge-ci-failed "CI failed"
FAKE_AUTO_MERGE=clean FAKE_CHECKS="Delve:completed:success,reset:completed:skipped" VERDICT_JSON="$pass" run merge-no-ci
no_merge_but_slack merge-no-ci "only other checks, none of the required ones"
FAKE_AUTO_MERGE=clean FAKE_CHECKS="ci:completed:success,quality:completed:success" VERDICT_JSON="$pass" run merge-check-missing
no_merge_but_slack merge-check-missing "one required check has not started"
FAKE_AUTO_MERGE=clean FAKE_CHECKS="ci:completed:success,build:completed:skipped,quality:completed:success" VERDICT_JSON="$pass" run merge-ci-skipped-job
expect merge-ci-skipped-job "a skipped required job does not hold the merge back" test "$(lines merge-ci-skipped-job merges)" = 1
FAKE_AUTO_MERGE=denied VERDICT_JSON="$pass" run merge-not-allowed
no_merge_but_slack merge-not-allowed "auto-merge refused for another reason"

# The PR changes while the script runs.
FAKE_HEAD_AFTER=def456 VERDICT_JSON="$pass" run moved-after-post
expect moved-after-post "an approval posted for a commit that is no longer the head is taken back" \
  grep -q 'reviews/55/dismissals' "$work/moved-after-post/dismissals"
expect moved-after-post "and nothing is merged" test "$(enabled moved-after-post)$(lines moved-after-post merges)" = 00

FAKE_LABELS_AFTER="no-auto-merge" VERDICT_JSON="$pass" run label-added-late
check label-added-late "a label added while the review is posted leaves the approval" 'length == 1 and .[0].event == "APPROVE"'
expect label-added-late "but stops the merge" test "$(enabled label-added-late)$(lines label-added-late merges)" = 00

FAKE_CHANGE_AT=3 FAKE_LABELS_AFTER="no-auto-merge" VERDICT_JSON="$pass" run label-added-last-second
expect label-added-last-second "a label added right after auto-merge went on switches it off again" \
  test "$(enabled label-added-last-second)$(disabled label-added-last-second)" = 11

# A comment does not replace the bot's earlier approval, so one that slipped in is dismissed.
FAKE_REVIEWS='[{"id":8,"state":"APPROVED","user":{"login":"lukas"}},{"id":9,"state":"APPROVED","user":{"login":"gleap-reviewer[bot]"}},{"id":10,"state":"COMMENTED","user":{"login":"gleap-reviewer[bot]"}}]' \
  FAKE_FILES=$'.github/workflows/ci.yml' VERDICT_JSON="$pass" run comment-clears-approval
expect comment-clears-approval "a 'needs a person' review dismisses the bot's standing approval" \
  test "$(cat "$work/comment-clears-approval/dismissals" 2>/dev/null)" = "repos/GleapSDK/Server/pulls/7/reviews/9/dismissals"

# A verdict nobody can read leaves the PR waiting; that must not be silent.
VERDICT_JSON="not json" run unreadable-slack
expect unreadable-slack "Slack hears when the verdict cannot be read" \
  slack_has unreadable-slack 'length == 1 and (.[0].text | contains("⚠️ *Review failed*")) and (.[0].text | contains("#7: Fix the paging"))
    and (.[0].text | endswith("→ Nothing was posted on the PR. Re-run the review or review it by hand."))'

# The label skip-review: no review ran, so there is no answer to read, and the PR merges like a clean pass.
SKIP_REVIEW=on VERDICT_JSON="" run skipped
check skipped "skip-review approves without a review and says so" \
  'length == 1 and .[0].event == "APPROVE" and .[0].commit_id == "abc123"
   and (.[0].body | startswith("## ⏭️ Review skipped\n\nNo review ran, because the pull request carries the `skip-review` label."))
   and (.[0].body | contains("Merges automatically once the required checks pass."))
   and (.[0].body | contains("What was checked") | not)'
expect skipped "and merges once the checks pass" test "$(enabled skipped)" = 1

SKIP_REVIEW=on VERDICT_JSON="" FAKE_FILES=$'src/a.ts\n.github/workflows/ci.yml' run skipped-protected
check skipped-protected "a protected path still needs a person" 'length == 1 and .[0].event == "COMMENT"'
expect skipped-protected "and is not merged" test "$(enabled skipped-protected)$(lines skipped-protected merges)" = 00

SKIP_REVIEW=on VERDICT_JSON="" FAKE_LABELS="skip-review,no-auto-merge" run skipped-held
check skipped-held "with no-auto-merge as well it is approved" 'length == 1 and .[0].event == "APPROVE"'
expect skipped-held "and a person merges it" test "$(enabled skipped-held)$(lines skipped-held merges)" = 00

SKIP_REVIEW=on VERDICT_JSON="" FAKE_REQUIRED="ci" run skipped-no-checks
expect skipped-no-checks "nothing merges when the branch does not require the checks" \
  test "$(enabled skipped-no-checks)$(lines skipped-no-checks merges)" = 00

AUTO_MERGE="" VERDICT_JSON="$pass" run merge-off
check merge-off "with auto-merge off a clean pass is approved" 'length == 1 and .[0].event == "APPROVE"'
expect merge-off "and nothing is merged" test "$(lines merge-off graphql)$(lines merge-off merges)" = 00

FAKE_HEAD=def456 VERDICT_JSON="$pass" run merge-head-moved
expect merge-head-moved "nothing is merged when the PR has newer commits" \
  test "$(lines merge-head-moved graphql)$(lines merge-head-moved merges)" = 00

VERDICT_JSON='{"verdict":"fail","outcome":"One bug.","checks":[{"category":"logic","subject":"Paging","result":"issue","note":"Skips a page."}],"not_verified":[],"findings":[{"file":"src/a.ts","line":10,"title":"Bug","failure_scenario":"x"}]}' run slack-one-finding
expect slack-one-finding "one finding reads as singular" \
  slack_has slack-one-finding '.[0].text | endswith("→ lukas: fix the 1 finding and push. It is re-reviewed automatically.")'

exit $failed
