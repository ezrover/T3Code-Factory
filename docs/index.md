# T3Code-Factory

An AI software factory for T3 Code. You describe a goal and how to tell it's done. Agents plan the work, build it and check it independently. You approve the plan, accept the result, and decide whether anything is pushed or released.

> **Status:** work in progress. [plan/STATUS.md](https://github.com/ezrover/T3Code-Factory/blob/main/plan/STATUS.md) shows what has been proven against the requirements.

[Get started](get-started.html){.button} [View on GitHub](https://github.com/ezrover/T3Code-Factory){.button .secondary}

## How does a goal move from idea to merged code?

::: {.flow}
1. **Plan.** You list the work packages, or planning agents write them.
2. **You approve the plan.** No build agent starts before this.
3. **Build.** One author per package works on a single branch in your project folder.
4. **Verify.** Fresh agents that wrote none of the code rerun the checks and use what changed.
5. **You accept.** A complete result is merged into your base branch.
6. **Push and release.** Asked only when you set a remote.
:::

## What do I need?

Git, Node 22 or newer, and a T3 Code release with Workflows (`t3 workflow --help` works).

## Does it change T3 Code?

It changes no T3 Code source. The Factory is a folder of workflows that runs on stock T3 Code. The install command copies them into `~/.t3/workflows`, and setting up a project sets that project's [runtime mode](settings.html#runtime-modes-and-full-access) in T3 Code.

## What's in it?

| Feature | What you get |
|---|---|
| [Gated goals](how-it-works.html) | A run stops at your questions before building and before merging. |
| [One branch, no worktrees](branches.html) | Each goal works on `factory/<goal>/main`. Unmerged work is never deleted. |
| [Independent verification](how-it-works.html) | A package passes only on two signals. |
| [Per-project settings](settings.html) | `.factory.json` sets models, effort, limits and verification strength. |
| [Automation](automation.html) | Recurring goals, a webhook, GitHub issue intake and a project monitor. |
| [Self-improvement](self-improvement.html) | After a run, a second model reviews it and fixes the Factory behind its tests. |
| [Privacy gate](contributing.html) | Git hooks that keep secrets and personal details out of commits and pushes. |

The build, verify and ship pattern follows Lauren Tan's (poteto) pstack.

