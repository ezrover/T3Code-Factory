#!/bin/sh
# Runs the harness inside WSL in a private mount namespace with the Windows drives unmounted, so the live
# Windows ~/.t3 cannot be read. Usage (from Windows): wsl -d Ubuntu -u root -- sh run-isolated.sh <wsl path of tests dir> <live-home-as-seen-from-wsl> [script] [replay src]
set -e
TESTS="$1"; LIVE="$2"; SCRIPT="${3:-harness.mjs}"; REPLAY="$4"
W=/tmp/factory-fh; rm -rf $W; mkdir -p $W; cp "$TESTS"/*.mjs $W/; mkdir -p $W/factory-src $W/factory; cp -r "$TESTS/../install.mjs" "$TESTS/../approve.mjs" "$TESTS/../monitor.mjs" "$TESTS/../factory.ts" "$TESTS/../factory-hook.ts" "$TESTS/../factory-recurring.ts" "$TESTS/../factory-monitor.ts" "$TESTS/../factory-intake.ts" "$TESTS/../lib" $W/factory-src/; cp -r "$TESTS/../skills" $W/factory/
cd $W; npm init -y >/dev/null; npm i t3@0.1.14 --ignore-scripts >/dev/null 2>&1
test -f node_modules/t3/bin/t3.mjs
# Copy the replay sources before the drives are unmounted (read only use of the T3 Code checkout).
if [ -n "$REPLAY" ]; then
  mkdir -p $W/replaysrc/scripts $W/replaysrc/src/orchestration-v2/testkit
  cp "$REPLAY/scripts/dev-replay-agent.ts" $W/replaysrc/scripts/
  cp -r "$REPLAY/scripts/dev-replay" $W/replaysrc/scripts/
  cp -r "$REPLAY/src/orchestration-v2/testkit/fixtures" $W/replaysrc/src/orchestration-v2/testkit/ 2>/dev/null || true
fi
echo "control, before isolation: $(ls -d "$LIVE" 2>&1 | head -1)"
unshare -m sh -c '
  for m in $(awk "\$2 ~ /^\/mnt\/[a-z]\$/ {print \$2}" /proc/mounts | sort -r); do umount -l "$m" 2>/dev/null || true; done
  if ls "'"$LIVE"'" >/dev/null 2>&1; then echo "ISOLATION FAILED: live home reachable"; exit 3; fi
  echo "control, inside namespace: live home unreachable"
  cd '"$W"' && if [ "'"$SCRIPT"'" = harness.mjs ]; then node harness.mjs node_modules/t3/bin/t3.mjs 3999 "'"$LIVE"'"; else node '"$SCRIPT"' node_modules/t3/bin/t3.mjs 3999 "'"$W"'/replaysrc"; fi
'
