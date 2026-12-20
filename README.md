# T3Code-Factory

An AI software factory for T3 Code, built on the Workflows feature in T3 Code's Labs settings. It follows the build, verify and ship pattern of [Lauren Tan's (poteto) pstack](factory/skills/LICENSE).

You describe a goal and how to tell it's done. Agents plan the work, build it and check it independently. You approve the plan, accept the result, and decide whether anything is pushed or released. The Factory changes no T3 Code source. Setup does set your project's runtime mode in T3 Code settings.

**Documentation site:** https://ezrover.github.io/T3Code-Factory/

## What it does

| Feature | What you get | Guide |
|---|---|---|
| Gated goals | A goal runs plan, build, clean-up, verification and acceptance. It stops at your questions: the plan, acceptance, and an optional push and release. | [How a run works](factory/README.md#how-a-run-works) |
| One branch, no worktrees | Each goal works on one branch, `factory/<goal>/main`, in your project folder. Only one goal runs per project at a time. The Factory never creates a git worktree, and it never deletes work that isn't merged. | [Branches and merging](factory/README.md#branches-and-merging) |
| Independent verification | Fresh agents that wrote none of the code rerun the checks and use what changed; a third can audit the diff. A package passes only on two signals. | [How a run works](factory/README.md#how-a-run-works) |
| Merge into your base branch | Factory checks a complete result against the current base before merging it. A separate push approval covers both the branch and an optional draft pull request. | [Branches and merging](factory/README.md#branches-and-merging) |
| Per-project settings | `.factory.json` in your project sets models, effort, limits, verification strength and more. | [Settings](INSTALL.md#settings-factoryjson) |
| Scheduled and triggered goals | A daily recurring goal, a webhook trigger, GitHub issue intake, and an hourly project monitor that audits active threads and queues fixes. | [Automation](INSTALL.md#automation) |
| Usage and owner-idle checks | Automatic starts wait while you're working in the project or a provider is short of usage. | [Admission checks](factory/README.md#when-a-start-is-refused-or-skipped) |
| Status at a glance | `node factory/runs.mjs` prints one page of what needs you, what is running, paused or skipped (and why), and what ended. | [Commands](factory/README.md#commands) |
| Self-improvement | After each run, a second model reviews that run's threads and fixes the Factory itself, behind its tests. | [Self-improvement](factory/README.md#self-improvement) |
| Privacy gate | Git hooks that keep secrets and personal details out of commits and pushes. | [CONTRIBUTING.md](CONTRIBUTING.md) |

## Quick start

You need Git, Node 22 or newer, and a T3 Code release with Workflows (`t3 workflow --help` works).

1. **Turn on Workflows.** In T3 Code, open **Settings → Labs → Workflows**. If Workflows doesn't appear in the sidebar, reload T3 Code.
2. **Add your project and this repository to T3 Code:**
   ```sh
   t3 project add /path/to/my-project
   t3 project add /path/to/T3Code-Factory
   ```
   Note the project ID printed for your project.
3. **Install and set up** from the `T3Code-Factory` folder (get it first with `git clone https://github.com/ezrover/T3Code-Factory && cd T3Code-Factory`):
   ```sh
   node factory/install.mjs install
   node factory/install.mjs setup --project "/path/to/my-project" --project-id "YOUR-T3-PROJECT-ID"
   ```
   On Windows, write paths as `C:/path/to/my-project`. Add `--runtime-mode full-access` only if you want agents in this project to run without asking (see [Runtime modes](INSTALL.md#runtime-modes-and-full-access)).
4. **Commit `.factory.json`** on your project's default branch. The Factory reads the committed copy, not your working copy. Add `.factory-records/` to your project's `.gitignore` if you want run records to stay local.
5. **Check it loaded:** `t3 workflow hooks` lists `factory-hook`.
6. **Start your first goal** with [First goal](INSTALL.md#first-goal), then approve the plan.

## Answering the Factory's questions

Every goal stops at `gate-plan` before any agent starts, and at `gate-accept` before anything is merged. You can answer in any of three places:

- **A thread in your project's sidebar.** While a question waits, the Factory opens a thread titled `Needs approval (<gate>): <goal>`. It shows what you're deciding (the plan's packages, scopes and checks, or the changes and any clash with your uncommitted work) and records your answer. Turn this off with `gates.approvalThread: false`.
- **The Workflows screen.** Press `Cmd+K` (macOS) or `Ctrl+K` (Windows and Linux) and choose **Open workflows**. Questions are under **Needs you**; every run is under **All runs**.
- **The terminal:**
  ```sh
  t3 workflow questions                                                             # what is waiting
  t3 workflow signal '{"choice":"Approve"}' --run <run-id> --wait gate-plan          # approve the plan
  t3 workflow signal '{"choice":"Reject","reason":"..."}' --run <run-id> --wait gate-plan
  node factory/runs.mjs                                                             # one-page status
  ```

## Models and hardware

The Factory runs no model of its own; it uses your T3 Code providers. [Which model each role uses and why](docs/models.md).

## Documentation

- [INSTALL.md](INSTALL.md): setup, first goal, every `.factory.json` setting, runtime modes, automation (recurring, webhook, issue intake, monitor), upgrading and removal.
- [factory/README.md](factory/README.md): every command and flag, the goal file, how a run works, every question the Factory asks, branches and merging, admission checks, the files it writes, limits, and tests.
- [CONTRIBUTING.md](CONTRIBUTING.md): contributing and the privacy git gate.
- [factory.md](factory.md): the design and its decisions ([HTML](factory.html), [PDF](factory.pdf)).
- [plan/](plan/): requirements, decisions and test evidence; [plan/STATUS.md](plan/STATUS.md) shows status against the requirements.

## License

Copyright © 2026 [HMI2.com](https://HMI2.com).

[MIT](LICENSE). The skills in `factory/skills` are copies under their own MIT licenses, from Lauren Tan ([pstack](https://github.com/cursor/plugins/tree/main/pstack)) and Cursor ([cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit)). The test replay agent in `factory/tests/vendor/replay` is MIT, from T3 Tools Inc.
