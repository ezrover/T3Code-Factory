---
name: verify-factory
description: Prove a Factory change - unit tests, real-server suites, install, and a desktop T3 Code run. Use after editing anything under factory/ or when running a Factory goal.
---

# Verify Factory

Run from the repository root (on Windows, in Git Bash).

For changes confined to documentation, verify the changed statements against their authoritative sources and render the changed content. Do not run unrelated application suites, reinstall workflows, or start a desktop goal merely to verify prose. If the change affects code, settings, tests, workflow behavior, or an executable example, use the applicable runtime checks below.

1. `node --test factory/tests/unit/*.test.mjs`: zero failures.
2. `sh factory/tests/run-all.sh` (WSL, throwaway server, free Replay agent; run with a resumable process handle). Run it from the checkout being verified (the project checkout on its one branch; never a worktree). Done when `/tmp/all-summary.log` ends `FINISHED` with every suite `exit=0 fail=0`. Failing output is in `/tmp/all-<suite>.log`. On macOS run `node factory/tests/run-local.mjs [suite ...]` instead (in the background; about 10 minutes for all): done when it prints `FINISHED` with every suite `exit=0 fail=0`; failing output is in `.archive/.tmp/replay/<suite>.log`. Each suite copies the source, so hold edits under `factory/` until it finishes.
3. A stopped or timed-out run can leave a server on port 3999 (`wsl -d Ubuntu -u root -- ss -H -ltnp 'sport = :3999'`). Kill only a PID confirmed to be that throwaway server.
4. Prove install using `node factory/install.mjs install --home <scratch directory>` for an unaccepted branch; `node factory/install.mjs install` puts accepted code where T3 Code runs it.
5. Launch behavior (CLI arguments, inheritance, gates) also needs a desktop run: Replay cannot show it.

## Desktop run

The owner's app is T3 Code (Nightly). The `t3` on PATH is too old, so use the app's own CLI:

```sh
export ELECTRON_RUN_AS_NODE=1
APP="$LOCALAPPDATA/Programs/t3code/T3 Code (Nightly).exe"
BIN="$(cygpath -w "$LOCALAPPDATA")\\Programs\\t3code\\resources\\server.asar\\apps\\server\\dist\\bin.mjs"
"$APP" factory/start.mjs goal.json --thread <your thread id> --t3 "$BIN"
"$APP" "$BIN" workflow questions
```

The owner answers the gates. Then read each started thread's `modelSelection` and mode (table `orchestration_v2_projection_threads` in `~/.t3/userdata/statev2.sqlite`, read-only) and compare with the starting thread.
