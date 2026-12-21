# Troubleshooting and upgrades

## Troubleshooting

| What you see | Why, and what to do |
|---|---|
| Workflows isn't in T3 Code | Turn on **Settings → Labs → Workflows** for the environment you're viewing, then reload T3 Code. |
| `t3 workflow` isn't a command | The `t3` on your PATH is too old. Use the [desktop app's CLI](commands.html#using-the-desktop-apps-cli). |
| T3 Code lists no Factory workflows after the install | A `package.json` with `"type": "commonjs"` in a folder above `~/.t3/workflows`, often your home folder. `install` warns about it. Remove that line. |
| "another goal is active in this project" | Only one goal runs per project. Wait for it to finish, or cancel it. |
| A start is refused because of uncommitted changes | Commit or stash your changes to tracked files. The Factory never stashes or discards them for you. |
| A start is refused because a `factory/*` branch exists | A previous goal left unmerged work. Merge it into your base branch or delete it yourself (`git branch -D factory/<goal>/main`), then start again. |
| The run paused at `factory.merge` | Git couldn't merge (a conflict, uncommitted work in the way, a moved base or a failing check). Fix the cause shown, then choose **Retry**, or **Stop**. |
| A launch is refused for its runtime mode | The project's mode in T3 Code is higher than the one approved. See [Runtime modes](settings.html#runtime-modes-and-full-access). |
| An automatic start was skipped | `node factory/runs.mjs` lists the reason: outside the window, owner not idle, usage reserve, stale approval, or another active goal. |
| `.factory.json` changes have no effect | Commit them on the default branch. |

## Upgrading and removing

- **Upgrade:** pull the Factory checkout, then run `node factory/install.mjs install` again. Finish active runs before upgrading. The installer checks for local edits before replacing workflows and helpers. Save any edits you want to keep before using `--force`. The installer refreshes the generated `source.mjs` pointer and removes obsolete files it owns.
- **A file the Factory didn't install** (for example your own `factory.ts`) blocks the install unless you add `--force`.
- **Remove:** `node factory/install.mjs uninstall` removes only the files in the manifest that you haven't edited (`--force` removes edited ones too). It leaves `.factory.json`, records, branches and T3 project settings alone. Stop active runs first, and use the same `--home` or `T3CODE_WORKFLOWS` you installed with.
