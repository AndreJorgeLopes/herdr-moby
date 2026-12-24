#!/bin/sh
# Prints the session file of the OMP process that runs under a process id (a terminal's
# program). Works for a profile without the session label hook: OMP keeps its file open.
# Subagent files are one folder deeper and do not match.
queue=$1
while [ -n "$queue" ]; do
  # shellcheck disable=SC2086
  set -- $queue
  pid=$1
  shift
  queue="$* $(pgrep -P "$pid" | tr '\n' ' ')"
  queue=${queue# }
  queue=${queue% }
  file=$(lsof -p "$pid" -Fn 2>/dev/null | sed -n 's|^n\(.*/agent/sessions/[^/]*/[^/]*\.jsonl\)$|\1|p' | head -n 1)
  if [ -n "$file" ]; then
    printf '%s\n' "$file"
    exit 0
  fi
done
exit 1
