#!/usr/bin/env bash
# APP-1373 deploy template shared by dev and production. Only publish counts,
# migration names, states and skipped IDs, never CLI errors or document text.
set -euo pipefail
MIGRATION_TIMEOUT=${MIGRATION_TIMEOUT:-360}
MIGRATION_POLL=${MIGRATION_POLL:-10}
MIGRATION_STALE=${MIGRATION_STALE:-120}
out="$RUNNER_TEMP/migrations.json"
before="$RUNNER_TEMP/migrations-before.json"
# Include startup and blocked CLI calls in the deadline, inside the workflow
# step's nine minutes.
deadline=$((SECONDS + MIGRATION_TIMEOUT))
series=migrations:runAll
convex_run() {
  local remaining=$((deadline - SECONDS))
  if [ "$remaining" -le 0 ]; then return 124; fi
  timeout -k 5 "$remaining" pnpm exec convex run "$@"
}
status() {
  if ! convex_run migrations:status > "$out" 2>/dev/null; then
    echo "::error::Could not read migrations:status for $series before the deadline." | tee -a "$GITHUB_STEP_SUMMARY"
    exit 1
  fi
  jq -es 'length == 1 and (.[0] | type == "array" and all(.[];
    (.name | type == "string" and length > 0) and
    (.state | type == "string") and (.processed | type == "number") and
    (.state != "success" or .isDone == true)))' "$out" > /dev/null 2>&1 || {
    echo "::error::Invalid migrations:status response for $series." | tee -a "$GITHUB_STEP_SUMMARY"
    exit 1
  }
}
report() {
  {
    echo "### Migrations"
    echo
    echo "| Migration | Status | Processed |"
    echo "| --- | --- | --- |"
    jq -r '.[] | "| \(.name) | \(.state) | \(.processed) |"' "$out"
  } >> "$GITHUB_STEP_SUMMARY"
}
# The counts migrations:report adds under the table, which a batch cannot
# write here. Only counts the series is done with, so a failure warns and
# leaves the deploy to go on.
counts() {
  local file="$RUNNER_TEMP/migration-counts.json"
  if ! convex_run migrations:report > "$file" 2>/dev/null ||
    ! jq -es 'length == 1 and (.[0] | type == "array" and all(.[];
      (.migration | type == "string") and (.count | type == "string") and
      (.value | type == "number")))' "$file" > /dev/null 2>&1; then
    echo "::warning::Could not read migrations:report. Run this workflow again for the newest commit on main before the next daily prune; if it fails again it reads too much for one query, and its counts come from the hand steps in docs/migrations/README.md." | tee -a "$GITHUB_STEP_SUMMARY"
    return 0
  fi
  if jq -e 'length > 0' "$file" > /dev/null; then
    {
      echo
      echo "| Migration | Count | Value |"
      echo "| --- | --- | --- |"
      jq -r '.[] | "| \(.migration) | \(.count) | \(.value) |"' "$file"
    } >> "$GITHUB_STEP_SUMMARY"
  fi
}
# Each failed or canceled migration, as "name state", whose
# entry is (stale) or is not (current) what it was before runAll.
stopped() {
  jq -r --arg cmp "$1" --slurpfile b "$before" '
    ($b[0] | map({key: .name, value: {state, error, cursor, processed}}) | from_entries) as $was
    | .[] | select(.state == "failed" or .state == "canceled")
    | select(({state, error, cursor, processed} == $was[.name]) == ($cmp == "stale"))
    | "\(.name) \(.state)"' "$out"
}
status
# runAll refuses an empty series.
if jq -e 'length == 0' "$out" > /dev/null; then
  printf '### Migrations\n\nNone in the series.\n' >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
cp "$out" "$before"
series=$(jq -c '[.[].name]' "$before")
# The CLI can print a first-batch error even on exit 0. Only
# publish the status fields below, never the raw return value.
start_series() {
  if ! convex_run migrations:runAll > /dev/null 2>&1; then
    echo "::error::Could not start migrations:runAll for $series before the deadline." | tee -a "$GITHUB_STEP_SUMMARY"
    exit 1
  fi
}
inherited=$(jq 'any(.[]; .state == "inProgress")' "$before")
start_series
stale_since=""
while :; do
  if [ $((SECONDS + MIGRATION_POLL)) -ge "$deadline" ]; then
    report
    echo "::error::No time left to confirm migrations: $series."
    exit 1
  fi
  sleep "$MIGRATION_POLL"
  status
  # Another run that deployed this backend meanwhile answers with
  # its own series: its status proves nothing about this one.
  listed=$(jq -c '[.[].name]' "$out")
  if [ "$listed" != "$series" ]; then
    echo "::error::migrations:status now lists $listed, not the series this run started: $series. Another deploy changed this backend; once it is done, run this workflow again for the newest commit on main."
    exit 1
  fi
  open=$(jq -r '[.[] | select(.state != "success") | .name] | join(", ")' "$out")
  if [ -z "$open" ] && [ "$SECONDS" -lt "$deadline" ]; then
    report
    counts
    echo "Every migration is complete."
    break
  fi
  # A failure written during this run fails it at once.
  failed=$(stopped current)
  if [ -n "$failed" ]; then
    report
    while IFS= read -r line; do
      echo "::error::Migration $line. Fix it and run this workflow again for the newest commit on main; it resumes where it stopped."
    done <<< "$failed"
    exit 1
  fi
  # runAll is a no-op while an older worker runs. That worker
  # only knows its original series. Start any remaining work once
  # when it goes idle, keeping the original deadline.
  active=$(jq 'any(.[]; .state == "inProgress")' "$out")
  if [ "$inherited" = true ] && [ "$SECONDS" -lt "$deadline" ] && [ "$active" = false ]; then
    inherited=false
    start_series
    continue
  fi
  # A migration that had failed before this run keeps that status
  # until its resumed batch runs, which waits in the scheduler behind
  # the migrations before it. Once no worker is active, an
  # unchanged failure for MIGRATION_STALE means its batch failed
  # again on the same row, or never started.
  stale=$(stopped stale)
  if [ -n "$stale" ] && [ "$active" = false ]; then
    stale_since=${stale_since:-$SECONDS}
    if [ $((SECONDS - stale_since)) -ge "$MIGRATION_STALE" ]; then
      report
      while IFS= read -r line; do
        echo "::error::Migration $line, unchanged for ${MIGRATION_STALE}s since this run resumed it: it failed again on the same row, or its batch never started. Fix it and run this workflow again for the newest commit on main; it resumes where it stopped."
      done <<< "$stale"
      exit 1
    fi
  else
    stale_since=""
  fi
  if [ "$SECONDS" -ge "$deadline" ]; then
    report
    echo "::error::Migrations not complete after ${MIGRATION_TIMEOUT}s: $open. Check the summary and run this workflow again for the newest commit on main to resume."
    exit 1
  fi
done
