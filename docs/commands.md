# Commands

Run these from the Factory checkout. Commands that call T3 Code take `--t3 <path>` when the `t3` on your PATH is too old.

| Task | Command |
|---|---|
| Install or upgrade the workflows | `node factory/install.mjs install [--home <user home>] [--force]` |
| Remove them | `node factory/install.mjs uninstall [--home <user home>] [--force]` |
| Set up a project | `node factory/install.mjs setup --project <repo> [--project-id <id>] [--runtime-mode <mode>] [--agents-repo <folder>]` (see [INSTALL.md](get-started.html#setup)) |
| Start a goal from a thread | `node factory/start.mjs goal.json --thread <thread id> [--t3 <path>] [--base-dir <T3 home>]`. Agents use that thread's provider, model, effort and runtime mode, and report to it. It refuses to start, changing nothing, if Workflows is off. Otherwise it sets the project's runtime mode in T3 Code to match, and warns if `.factory.json` has uncommitted changes. |
| Check a goal offline | `node factory/start.mjs goal.json --check` checks required fields, package dependencies and criterion coverage. It prints the package order without contacting T3 Code or changing settings. It cannot verify provider access, the checkout or packages that planners have yet to write. |
| Start a goal directly | `t3 workflow start factory --input '<goal JSON>' --key <unique key>` |
| See what's waiting for you | `t3 workflow questions`, or **Open workflows → Needs you** in T3 Code |
| Answer a question | `t3 workflow signal '{"choice":"Approve"}' --run <run id> --wait <gate id>`. A choice that needs a reason: `'{"choice":"Reject","reason":"..."}'` |
| One-page status of every run | `node factory/runs.mjs [--out <file>] [--limit <n>] [--t3 <path>] [--base-dir <T3 home>]`. Sections: Needs you, Running or waiting, Paused (with the reason), Skipped (with the reason), Other states, Ended. `--limit` is 100 by default (1–500). |
| Inspect runs | `t3 workflow list [--status skipped]`, `t3 workflow show <run id>` |
| Stop a goal | `t3 workflow cancel <run id> --reason '<why>'`, then `node factory/stop.mjs <goalId> --project <repo> [--folder <records folder>] [--t3 <path>] [--base-dir <T3 home>]` (see [Stopping a goal](branches.html#stopping-a-goal)) |
| Approve a recurring or webhook template | `node factory/approve.mjs <template> [--t3 <path>] [--base-dir <T3 home>]` (see [INSTALL.md](automation.html#recurring-and-webhook-goals)) |
| Manage project monitors | `node factory/monitor.mjs add <config.json> [--apply-mode]`, `list`, `enable <name>`, `disable <name>`, `remove <name>`, `run-now` (see [INSTALL.md](automation.html#project-monitor)) |
| Judge a proposed change to your rules repository | `node factory/evaluate-proposal.mjs <cases.mjs> --goal-dir <goal records folder> --agents <rules repository>`. Writes `proposals/<name>.json`; exit code 0 means it can be adopted. |
| Run the unit tests | `node --test factory/tests/unit/*.test.mjs` |
| Privacy gate | `node factory/scripts/privacy-gate.mjs --install-hooks` (checks every commit, commit message and push, including PDF text), `--repo` (working tree, history and git identity), `--staged`, `--all-commits` |

T3 home folder: `--base-dir`, then `T3CODE_HOME`, then `~/.t3`. `install` takes `--home <user home>` instead.

## Using the desktop app's CLI

If `t3 workflow --help` fails, the `t3` on your PATH is older than your desktop app. Use the app's own CLI.

- **Windows** (desktop app):
  ```sh
  export ELECTRON_RUN_AS_NODE=1
  APP="$LOCALAPPDATA/Programs/t3code/T3 Code (Nightly).exe"
  BIN="$(cygpath -w "$LOCALAPPDATA")\\Programs\\t3code\\resources\\server.asar\\apps\\server\\dist\\bin.mjs"
  "$APP" "$BIN" workflow questions
  "$APP" factory/start.mjs goal.json --thread <thread id> --t3 "$BIN"
  ```
- **macOS:** `~/.local/bin/t3` provides `t3 workflow`. Otherwise pass `--t3 "/Applications/T3 Code (Nightly).app/Contents/Resources/app.asar/apps/server/dist/bin.mjs"`.
