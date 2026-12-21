#!/bin/sh
# Runs every real-server suite in the isolated wrapper. Usage (Git Bash): sh factory/tests/run-all.sh
export MSYS_NO_PATHCONV=1
TESTS=$(wsl -d Ubuntu -u root -- wslpath -u "$(cygpath -am "$(dirname "$0")")") || exit 1
# One run at a time: the suites share a port and these log files. A lock left by a dead run is taken over.
LOCK=/tmp/factory-run-all.lock
until mkdir "$LOCK" 2>/dev/null; do
  owner=$(cat "$LOCK/pid" 2>/dev/null)
  if [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; then rm -rf "$LOCK"; else sleep 15; fi
done
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT
rm -f /tmp/all-summary.log
failed=0
for t in in-t3-phase1 in-t3-phase2 in-t3-rounds in-t3-cycle in-t3-restart in-t3-phase8 in-t3-allpass in-t3-launch in-t3-monitor; do
  timeout 480 wsl -d Ubuntu -u root -- sh "$TESTS/run-isolated.sh" "$TESTS" "$(wsl -d Ubuntu -u root -- wslpath -u "$(cygpath -am "$HOME/.t3")")" $t.mjs "$TESTS/vendor/replay" > /tmp/all-$t.log 2>&1
  code=$?
  if [ "$code" -ne 0 ]; then failed=1; fi
  echo "$t exit=$code pass=$(grep -c '"ok": true' /tmp/all-$t.log) fail=$(grep -c '"ok": false' /tmp/all-$t.log)" >> /tmp/all-summary.log
done
echo FINISHED >> /tmp/all-summary.log
cat /tmp/all-summary.log
exit "$failed"
