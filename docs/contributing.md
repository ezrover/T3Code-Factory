# Contributing

Thanks for helping out.

## Enable the privacy & secret git gate

Before making your first commit, enable the repository's `pre-commit`, `commit-msg` and `pre-push` hooks. Do this once in every clone:

```sh
node factory/scripts/privacy-gate.mjs --install-hooks
```

The git gate scans every staged file, commit message, outgoing commit and commit author/committer identity, including the text of PDF pages, for personal emails, user home paths, private repository names, real UUIDs, private IPs, secrets, this machine's account and host names, and any local blocklist terms (stored untracked in `.git/privacy-blocklist.txt` or `~/.config/t3code-factory/privacy-blocklist.txt`). A push may carry only branches and tags.

Add your own name and the names of your private projects to the blocklist, one per line: the gate cannot guess them. It does not read text inside images, and `git commit --no-verify` or `git push --no-verify` skips it, so never use those here.

Configure a GitHub noreply email in your local clone before committing:

```sh
git config user.email "<your-handle>@users.noreply.github.com"
```

GitHub Actions runs the same scan, plus gitleaks, on every push and pull request, so a skipped hook is still caught.

## Run the unit tests and full audit

The unit tests run with Node. There is no install step. From the repository root, run:

```sh
node --test factory/tests/unit/*.test.mjs
node factory/scripts/privacy-gate.mjs --repo
```

A passing run reports zero failures. GitHub Actions runs the unit tests on every push and pull request.

## Tests

- Run `node factory/tests/proof.mjs --run` to record unit results and, on Windows with WSL, the Replay suites. Add `--nightly` on Windows to test the installed Nightly CLI in a temporary profile. Run `node factory/tests/proof.mjs` to read the latest local results. The report flags changes to the revision or checked files. Historical pilot notes in the requirements index stay separate.

- `node --test factory/tests/unit/*.test.mjs` runs the unit tests: settings, records, install, git, the launcher, verification, evidence, harness, merge and push, scheduling, intake, monitor, privacy and the pipeline rules.
- `sh factory/tests/run-all.sh` runs the real-server suites (Windows only: it needs Git Bash and WSL). They drive a throwaway T3 Code server with its own home and the free Replay provider, under WSL on Windows. Results are in `/tmp/all-summary.log`.
- `node factory/tests/run-local.mjs [suite ...]` runs the same suites on a Mac, using the installed desktop app's CLI. Each suite gets its own throwaway server and T3 home. Logs are in `.archive/.tmp/replay/`.
- `node factory/tests/status.mjs` regenerates [plan/STATUS.md](https://github.com/ezrover/T3Code-Factory/blob/main/plan/STATUS.md), the status against the requirements.

The Replay provider can't give a real verdict or measure real usage, so a run with a real provider is still needed to prove the agents' work (see `plan/PLAN.md`).
