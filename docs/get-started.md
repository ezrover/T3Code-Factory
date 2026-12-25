# Get started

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
   On Windows, write paths as `C:/path/to/my-project`. Add `--runtime-mode full-access` only if you want agents in this project to run without asking (see [Runtime modes](settings.html#runtime-modes-and-full-access)).
4. **Commit `.factory.json`** on your project's default branch. The Factory reads the committed copy, not your working copy. Add `.factory-records/` to your project's `.gitignore` if you want run records to stay local.
5. **Check it loaded:** `t3 workflow hooks` lists `factory-hook`.
6. **Start your first goal** with [First goal](#first-goal), then approve the plan.

## Setup

1. **Requirements.** Git, Node 22 or newer, and a T3 Code release with Workflows and the `t3 workflow` CLI. If the `t3` on your PATH is older than your desktop app, see [Using the desktop app's CLI](commands.html#using-the-desktop-apps-cli).
2. **Turn on Workflows** in T3 Code: **Settings → Labs → Workflows** (this sets `"workflowsEnabled": true` in `~/.t3/userdata/settings.json`). T3 Code reloads `~/.t3/workflows` by itself. If Workflows doesn't appear, reload T3 Code. To open it at any time, press `Cmd+K` (macOS) or `Ctrl+K` (Windows and Linux) and choose **Open workflows**.
3. **Add your project to T3 Code** with `t3 project add /path/to/my-project`, which prints the project ID. To find the ID of an existing project, read `projectId` from `t3 thread list --project /path/to/my-project --json`.
4. **Install the workflows** from your Factory checkout:
   ```sh
   git clone https://github.com/ezrover/T3Code-Factory && cd T3Code-Factory   # if you have not yet
   node factory/install.mjs install
   ```
   This copies the five workflows (`factory`, `factory-hook`, `factory-recurring`, `factory-intake`, `factory-monitor`) and their helpers into `~/.t3/workflows`, along with a manifest of what it installed. Keep the checkout where it is: the commands below and self-improvement run from it.
5. **Set up your project:**
   ```sh
   node factory/install.mjs setup --project "/path/to/my-project" --project-id "YOUR-T3-PROJECT-ID"
   ```
   - If your project has no `.factory.json`, setup creates `{"factoryFolder": ".factory-records"}`. An existing file is kept.
   - With `--project-id`, setup sets the project's runtime mode in T3 Code to `agents.permissionMode` (default `auto`). If a different mode is already set, it stops and tells you; pass `--runtime-mode <mode>` to replace it. See [Runtime modes](settings.html#runtime-modes-and-full-access).
   - `--agents-repo <folder>` names your own rules repository (a folder with an `AGENTS.md`). Changes to it are flagged during a run. Setup refuses a path that conflicts with the one already in `.factory.json`.
   - Setup never commits or pushes.
6. **Commit `.factory.json`** on your project's default branch. The Factory reads the committed copy so that a goal's branch can't loosen its own limits. Uncommitted edits are ignored, with a warning. The default branch is `origin/HEAD`, then `main`, then `master`, then the current branch.
7. **Decide where records live.** Run records go in `.factory-records/<goal>/` (or your `factoryFolder`). The Factory keeps them out of your commits and saves them on a hidden ref. Add the folder to `.gitignore` too if you want it ignored everywhere.
8. **Check it loaded:** `t3 workflow hooks` lists `factory-hook`.
9. **For self-improvement**, also add the Factory repository to T3 Code: `t3 project add /path/to/T3Code-Factory`.

Use `--home <folder>` to install into another user home (the workflows go in `<folder>/.t3/workflows`). Without `--home`, the folder is `T3CODE_WORKFLOWS` if set, then `$T3CODE_HOME/workflows`, then `~/.t3/workflows`. To try the Factory safely, use a scratch home and a scratch repository.

## First goal

Write a goal file outside your repository, using your own project path, ID, provider and model:

```json
{
  "projectPath": "/path/to/my-project",
  "projectId": "YOUR-T3-PROJECT-ID",
  "goalId": "first-goal",
  "goal": "Document how to run this project's tests",
  "criteria": ["The documented command runs successfully"],
  "baseBranch": "main",
  "packages": [{"id": "pkg-docs-1", "title": "Test instructions", "message": "Document and check the existing test command"}],
  "provider": "codex",
  "model": "gpt-6.3-astra"
}
```

The `provider` and `model` shown are examples; use IDs that exist in your T3 Code. To find a thread ID for `--thread`, run `t3 thread list --project /path/to/my-project --json` and read `threadId`.

Start it from a T3 Code thread, so the agents use that thread's provider, model, effort and access:

```sh
node factory/start.mjs goal.json --thread <your thread id>
```

Or start it directly: `t3 workflow start factory --input "$(cat goal.json)" --key first-goal`. Leave out `packages` and a planning agent writes them. Every field is described in [The goal file](how-it-works.html#the-goal-file).

Before starting, make sure your project has no uncommitted changes to tracked files, no other Factory goal is active in it, and no leftover `factory/*` branch exists. Then:

1. The plan question appears. Review the packages and agent settings, then **Approve**, or **Reject** with a reason.
2. Agents build and verify each package in turn on `factory/first-goal/main`.
3. The acceptance question shows what was merged, what was refused, and whether the result passes against your current base branch. **Accept** merges it into `main`. **Reject** with a reason rebuilds it, up to `limits.acceptCycles` times.
4. This example has no `remote`, so nothing is pushed.
