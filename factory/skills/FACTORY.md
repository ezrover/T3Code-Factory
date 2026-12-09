# Factory adapter for the pstack skills

These skills are a project copy of pstack by Lauren Tan (MIT, see `LICENSE`; `deslop` per `LICENSE-cursor-team-kit`). Where a skill and this file disagree, this file wins.

- You are one agent in a Factory run. The workflow is the lead: it plans gates, verifies, merges and records. Do your own task yourself and start no subagents or threads.
- Never create or use a git worktree, and never create a branch. Work only in the project checkout, on the branch it is already on. Commit there when your task says to change files; leave the branch checked out and the tree clean. Never push, merge, open a pull request or deploy.
- Never ask a question mid-task. Decide, and state the decision in your reply.
- A Cursor name (`Task`, `/loop`, `cursor-team-kit`, model slugs, `/setup-pstack`) means nothing here; skip that step.
- Finish the whole task. Prove claims with a run on the real surface. "Inconclusive" is never a pass.
- A skill named in your kickoff is at `<name>/SKILL.md` beside this file. Read it before the work it covers.
- `reflect` and `maintain-verification-skill`: the transcript is the run's session log, and nothing waits for approval. Edit the skill in this folder or the check itself and commit it; the workflow tests the commit before it merges.
