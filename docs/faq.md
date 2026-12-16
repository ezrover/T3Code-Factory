# FAQ

## Can it merge or push without asking me?

A merge happens after you accept the result. A push happens only when the goal file names a `remote` and you choose **Push**. The Factory opens draft pull requests and never marks one ready or merges it.

With Full access, agents can run any command and can answer the Factory's own questions. Use a restricted mode if a person must approve each plan and acceptance. See [runtime modes](settings.html#runtime-modes-and-full-access).

## Can I run two goals at once?

One goal can be active per project. Goals in different projects can run at the same time.

## Does it use git worktrees?

No. Each goal works on one branch, `factory/<goal>/main`, in your project folder.

## What happens to my uncommitted work?

A goal won't start, switch branches or run its integration check while tracked files have uncommitted changes. The Factory never stashes or discards them.

## Is the verifier a different model?

By default the verifier is a fresh agent on the same provider as the author, so it can share the author's blind spots. Every such verdict is labelled self-review. Set `verification.crossFamily` to verify with another provider. See [settings](settings.html#settings-factoryjson).

## How do I stop a goal?

Cancel the run, then stop the agent threads it lists. A cancelled goal keeps its branch, commits and records. See [stopping a goal](branches.html#stopping-a-goal).

## Does it keep running when my computer sleeps?

No. Runs advance only while the computer is awake and T3 Code is running.

## What is the license?

MIT. The bundled skills are copies under their own MIT licenses, from Lauren Tan and Cursor.

