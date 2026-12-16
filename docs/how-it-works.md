# How a run works

The roles and their order follow [pstack](https://github.com/ezrover/T3Code-Factory/blob/main/factory/skills/LICENSE)'s poteto mode, using the copy of its skills in `factory/skills`. Every agent is an ordinary thread in your project's sidebar, titled `<your thread's title> - <step>`, which you can open and steer.

1. **Plan.** Each criterion needs a package. An explicit `criterion` names the requirement it covers. Otherwise Factory assigns criteria in dependency order, reusing the last one for any extra packages. If the goal names no packages, `quality.planners` agents restate the goal, trace the code and write packages. With more than one, a judge picks the best plan.
2. **You approve the plan** (`gate-plan`). The question shows the packages, the agents' model, current usage and any warning about this computer (for example: keep it awake).
3. **Build.** Before launching a thread, Factory checks the current project permission mode. For restricted runs, set an explicit project mode at or below the approved level. The closing reviewer uses the separate Factory project, so register that checkout in T3 Code and set its mode too. On `factory/<goal>/main` in your project folder, one author per package, one package after another, in dependency order. Bugs are fixed test-first. An author who lists open items fails the round before any verifier starts.
4. **Clean** (only with `quality.cleanup`). An agent removes slop and needless comments.
5. **Verify.** `verification.swarmLanes` fresh, read-only agents that wrote none of the code rerun the checks, use the changed surface and audit the diff; `quality.adversary` adds one that tries to break it. A pass needs two signals. On a failure, only the failing reports go back to the author for another round, up to `verification.maxRounds`. A package that never passes is rolled back off the branch; its commits stay reachable through a hidden ref.
6. **Integration check.** The goal is merged with your base branch as it is now, on a detached checkout in the project folder, and `integrationCommand` runs there. A conflict counts as a failed check.
7. **You accept** (`gate-accept`). The question shows what was merged and refused, the threads still running, and the integration result. **Reject** with a reason sends every package back to be rebuilt, up to `limits.acceptCycles` times.
8. **Merge.** Factory checks that every criterion has a passing verdict, every package passed verification and joined the goal branch, and integration succeeded. It checks the branch tip against the last verified commit. If the base moved while you decided, Factory checks integration again. Accepting incomplete work saves a report and stops before merge or push.
9. **Push and release** (only with `remote`). `gate-push` pushes the goal branch and, with `forge: "gh"`, opens a draft pull request. `gate-release` records your ship decision and does nothing else: the Factory never marks a pull request ready or merges it.
10. **Report.** An accepted run ends with `delivery-report.json`. It records whether the done signals agree: the authors finished, the verifiers passed, the check against the current base passed, and the commit is on the base branch.
11. **Improve.** A second model reviews the run (see [Self-improvement](self-improvement.html#self-improvement)).

Each agent that finishes is reported to the starting thread, and each agent settles its own thread when done.

## The goal file

| Field | Required | Meaning |
|---|---|---|
| `projectPath` | yes | The project's folder. |
| `projectId` | yes | Its T3 Code project ID. |
| `goalId` | yes | Lowercase letters, digits and dashes, up to 41 characters. It names the branch `factory/<goalId>/main`. |
| `goal` | yes | What to achieve. |
| `criteria` | yes | One or more acceptance criteria. Packages refer to them as `AC-1`, `AC-2`, and so on. |
| `baseBranch` | yes | The branch to build from and merge into. |
| `provider`, `model` | yes | The authors' model, unless `.factory.json` sets `agents.provider` and `agents.model`. |
| `modelOptions` | no | Model options such as `["effort=high"]`. |
| `packages` | no | The work, in order. Leave it out and planning agents write it. |
| `packages[].id` | yes | `pkg-` followed by lowercase letters, digits and dashes, unique. |
| `packages[].title`, `.message` | yes | A short title, and the instructions for the author. |
| `packages[].criterion` | no | The criterion it satisfies, such as `AC-2`. |
| `packages[].fileScope` | no | Paths it may change. |
| `packages[].checks` | no | Commands that prove it. The author must report a `Baseline:` line (the result before the change) or the package fails. |
| `packages[].dependencies` | no | Package ids that must finish first. No cycles. |
| `requireChecks` | no | Every package must have `checks`. Always on for planner-written packages. |
| `fileScope` | no | Paths the goal as a whole may change. Required in a template that needs a standing approval. |
| `integrationCommand` | no | A command run on your current base branch with the goal merged in, before the acceptance question, such as `npm test`. Its arguments are split on spaces, with no quoting. |
| `remote` | no | The git remote to push to. Without it, there is no push question. |
| `forge` | no | `"gh"` opens a draft pull request with the GitHub CLI after a push. |
| `runtimeMode` | no | The runtime mode you approve for the agents (see [Runtime modes](settings.html#runtime-modes-and-full-access)). |
| `packageTimeoutMinutes`, `reminderMinutes` | no | Per-goal versions of the `limits` settings. |
| `parentThread`, `parentTitle` | no | The thread that agents report to, and their title prefix. `start.mjs` fills these in. |
