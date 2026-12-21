# Factory

Stock T3 Code workflows that run a gated, multi-agent build. Code and user docs: `factory/` and `factory/README.md`. Design: `factory.md`, the only source of `factory.html` and `factory.pdf` (rebuild with `bash docs/_src/design/build.sh`, whose header lists what it needs). Requirements, decisions and evidence: `plan/`.

## Rules

- Change no T3 Code source. Run no server against `~/.t3`; reading it is fine.
- Never store or commit personal, host, or private project details (real names, emails, usernames, real local paths or drive/root folders, machine names, private repository names or URLs, real project IDs, private IPs, or secrets) in any tracked file, PDF, test, doc, commit author/committer metadata, or commit message; use generic placeholders and a noreply git identity only. Enable the git gate with `node factory/scripts/privacy-gate.mjs --install-hooks` and keep `node factory/scripts/privacy-gate.mjs --repo` and `factory/tests/unit/privacy.test.mjs` passing.
- No worktrees, anywhere: not in this repository, not in a Factory run, not in any project the Factory builds. Never run `git worktree add`, start a thread with `--worktree`, or use `EnterWorktree` or `isolation: "worktree"`. The Factory refuses them in code (`factory/lib/git.mjs`), tells every agent so (`factory/skills/FACTORY.md`) and fails `factory/tests/unit/no-worktree.test.mjs` if one returns.
- One branch at a time. At most one branch besides `main` may exist in a repository, whether you or the Factory made it (the Factory's is `factory/<goal>/main`). Work on it in place, in the project checkout; never stash or discard the owner's uncommitted work to switch. Do not create a second branch until the first is merged and deleted.
- If a branch cannot be merged (a conflict, uncommitted work in the way, a moved base, a failing check), stop and ask the owner for help. Do not force it, delete it, discard its work or open a second branch. The Factory does the same: it asks at `factory.merge` and leaves everything as it was.
- Complete, verified, accepted work is merged into the base branch (`main`): the workflow does this at acceptance, and you do the same for the branch you or your agents finished by hand. The owner authorized that merge commit (2026-12-07); pushing still needs their command. Once the merge is done, delete the merged branch (`git branch -d`) so no stale branch piles up.
- `plan/STATUS.md` is the status against the requirements. Regenerate it with `node factory/tests/status.mjs` after changing a requirement or a test; state a new proof in that script.
- A change to behavior updates `factory/README.md`, `plan/SPEC.md` and, for a decision, `factory.md` and `plan/PRD.md`.

- A thread you or the Factory start reports to the starting thread when it finishes and is then settled. Settle it yourself with `t3_thread_organize` once you have read its report, if it is still active.

- The website in `docs/` is generated from `README.md`, `INSTALL.md`, `factory/README.md`, `CONTRIBUTING.md` and `docs/_src/`. After changing one, run `python3 docs/_src/build.py` and keep the output in the same commit.

## Self-improvement

Every file here may be changed to make the next run better: workflows, settings, rules, skills, tests, docs. A change earns its place with higher output quality or efficiency, less redundancy, or a stronger check, and leaves no technical debt.

## Proving a change

Use the `verify-factory` skill before calling any change under `factory/` done.
