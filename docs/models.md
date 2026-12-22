# Models and hardware

The Factory runs no model of its own. Its agents are ordinary T3 Code threads that use the providers you have set up, so your computer's memory and processor matter only for T3 Code and your project's own build and tests.

## Which model does each role use?

| Role | Default | Why |
|---|---|---|
| Authors and planners | The provider, model, effort and access of the thread you start from | One choice, made where you already make it. |
| Verifiers | A fresh thread on the same provider and model | It works with a single provider. The verifier can share the author's blind spots, so verdicts are labelled self-review. |
| Closing reviewer | Another provider: Codex `gpt-6.3-astra` for Claude and Antigravity runs, Claude `claude-sonnet-5-6` for Codex runs, medium effort | A second model family looks for what the first one misses. |

The model names are defaults in the settings. Check that they exist in your T3 Code.

## What should I change if I have more budget or providers?

These are settings in [`.factory.json`](settings.html#settings-factoryjson). Their effect on quality has not been measured.

| Goal | Setting |
|---|---|
| Verify with another model family | `verification.crossFamily: "prefer"` |
| Add a third verifier that audits the diff | `verification.swarmLanes: 3` |
| Add an agent that tries to break the change | `quality.adversary: true` |
| Compare several plans | `quality.planners: 3` |
| Spend less | Keep the defaults, and set a cheaper `verifiers.model` |

## What does the computer need?

Git, Node 22 or newer and T3 Code with Workflows. It must stay awake with T3 Code running, because runs advance only then.

