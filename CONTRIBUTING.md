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
