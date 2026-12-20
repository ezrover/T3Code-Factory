// F-905: which project-local poteto skills each Factory role reads, and the records and replies of the planning roles.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lastReply } from "./agents.mjs";
import { outputPath } from "./files.mjs";
import { redact } from "./evidence.mjs";

export const ROLE_SKILLS = {
  planner: ["in-your-own-words", "how", "figure-it-out", "architect", "create-verification-skill", "principle-sequence-verifiable-units"],
  judge: ["arena", "architect"],
  author: ["poteto-mode/worker.md", "principle-sequence-verifiable-units", "principle-prove-it-works", "tdd"],
  cleaner: ["deslop", "no-comments", "agents/comment-sicko.md"],
  verifier: ["swarm", "principle-prove-it-works"],
  adversary: ["interrogate", "blast-radius"],
  reviewer: ["reflect", "maintain-verification-skill", "show-me-your-work", "principle-encode-lessons-in-structure", "principle-subtract-before-you-add"],
};

/** The opening of every agent's task: where the skills are and which ones its role reads. */
export function kickoff(skillsDir, role) {
  const at = (name) => `${skillsDir}/${name.endsWith(".md") ? name : `${name}/SKILL.md`}`.replaceAll("\\", "/");
  return `Read ${at("FACTORY.md")} before anything else, then these skills:\n${ROLE_SKILLS[role].map((s) => `- ${at(s)}`).join("\n")}\n\n`;
}

const shape = `{"packages":[{"id":"pkg-1","title":"...","message":"the full task","criterion":"AC-1","fileScope":["path"],"dependencies":[],"checks":["command"]}]}`;

export const plannerPrompt = ({ goal, criteria }) =>
  `You plan this goal and change no files.\nGoal: ${goal}\n${criteria.map((c, i) => `AC-${i + 1}: ${c}`).join("\n")}\n` +
  `Restate the goal and the smallest change that meets it, trace the affected code, and split the work into the smallest independently verifiable packages. ` +
  `Give each a file scope that no parallel package shares. If the project has no scripted way to prove the changed behavior, make the first package create one and let the others depend on it.\n` +
  `Assign each package one criterion and at least one check. Cover every listed criterion. End your reply with one fenced json block shaped like ${shape}`;

export const judgePrompt = ({ goal, plans }) =>
  `You judge competing plans for this goal and change no files.\nGoal: ${goal}\n\n${plans.map((p, i) => `## Plan ${i + 1}\n${JSON.stringify(p)}`).join("\n\n")}\n\n` +
  `Pick the plan with the clearest ownership of state. Preserve coverage of every criterion and at least one check per package. End with one fenced json block shaped like ${shape}`;

export const cleanerPrompt = ({ base }) =>
  `Clean the change on your branch (the diff from ${base}) before it is verified: remove slop and needless comments, and change no behavior. ` +
  `Commit what you change. If nothing needs cleaning, change nothing.`;

/** The packages in a planning reply's last json block. Anything unusable is an error, never a guess. */
export function parsePackages(reply) {
  const raw = String(reply);
  const text = /\[(user|assistant)\]/.test(raw) ? lastReply(raw) : raw;
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  if (!blocks.length) throw new Error("the planner returned no json block; nothing was started");
  const { packages } = JSON.parse(blocks.at(-1)[1]);
  if (!Array.isArray(packages) || !packages.length) throw new Error("the planner returned no packages; nothing was started");
  for (const p of packages) {
    const text = (v) => typeof v === "string" && v !== "";
    const list = (v) => v === undefined || (Array.isArray(v) && v.every(text));
    if (!/^pkg-[a-z0-9][a-z0-9-]{0,30}$/.test(p.id ?? "") || !text(p.title) || !text(p.message) || !list(p.dependencies) || !list(p.checks) || !list(p.fileScope) || !(p.criterion === undefined || text(p.criterion))) throw new Error(`the planner returned a bad package: ${JSON.stringify(p).slice(0, 200)}`);
  }
  if (new Set(packages.map((p) => p.id)).size !== packages.length) throw new Error("the planner repeated a package id");
  return packages;
}

/** Prompt for a visible, read-only owner-approval thread spawned whenever a Factory gate waits. */
export function gateApprovalPrompt({ goalId, runId, gateName, kind, title, choices = [], baseBranch = "", goalBranch = "", packages = [] }) {
  const choiceLines = choices.map((c) => `- **${c.value}**${c.description ? ` — ${c.description}` : ""}${c.requireReason ? " *(requires a brief reason)*" : ""}`).join("\n");
  const firstChoice = choices[0]?.value ?? "Approve";
  const packageSection = kind === "factory.plan" && Array.isArray(packages) && packages.length
    ? `\n**Proposed packages (${packages.length}):**\n${packages.map((pk) => `- \`${pk.id}\`: ${pk.title}${pk.fileScope?.length ? ` (scope: ${pk.fileScope.join(", ")})` : ""}${pk.checks?.length ? ` [checks: ${pk.checks.join("; ")}]` : ""}`).join("\n")}\n`
    : "";
  const reviewStep = kind === "factory.accept" && baseBranch && goalBranch
    ? `2. Run read-only git inspection before asking: \`git diff --stat ${baseBranch}...${goalBranch}\`, \`git log --oneline ${baseBranch}..${goalBranch}\`, and \`git status --short\` (flag if any changed file overlaps the owner's uncommitted working-tree files). Summarize the actual changes per package, verification verdicts, and any refused packages/reasons clearly in plain English.\n3. NEVER approve, reject, merge, or invent an answer on your own. Ask the owner for their choice using your question tool (or wait for their direct reply if no question tool is available).\n4. Only AFTER the owner explicitly answers, deliver their exact choice to the workflow:`
    : `2. NEVER approve, reject, or invent an answer on your own. Present the summary${packageSection ? " and proposed packages" : ""} above clearly and ask the owner for their choice using your question tool (or wait for their direct reply if no question tool is available).\n3. Only AFTER the owner explicitly answers, deliver their exact choice to the workflow:`;
  const finalStepNum = kind === "factory.accept" && baseBranch && goalBranch ? 5 : 4;
  return `A Factory workflow gate is waiting for the owner's decision (root workspace, NO worktree; do NOT edit, commit, push, or merge any repository files yourself).

- **Goal:** \`${goalId}\`
- **Workflow run:** \`${runId}\`
- **Gate:** \`${gateName}\` (\`${kind}\`)
- **Summary:** ${title}
${packageSection}
**Choices:**
${choiceLines}

STEPS (STRICT):
1. First run \`t3 workflow questions\` to verify run \`${runId}\` gate \`${gateName}\` is still open. If the question is absent, check the run with \`t3 workflow show ${runId}\`. Registration may still be in progress. Retry the question lookup for up to 60 seconds while the run is active. Never signal a missing gate. If it was already answered or cancelled, report that briefly and settle this thread immediately.
${reviewStep}
   \`t3 workflow signal '{"choice":"${firstChoice}"}' --run ${runId} --wait ${gateName}\`
   (Replace \`${firstChoice}\` with the owner's chosen value; include \`"reason":"..."\` when the choice requires a reason or the owner gave one.)
${finalStepNum}. If the CLI signal succeeds, confirm it briefly. If it fails due to permissions or CLI path, print the exact command and tell the owner they can also click it in \`/workflows\` -> **Needs you**.`;
}

/** The append-only decision log (show-me-your-work). A replayed step carries the same id and is written once. */
export function logDecision(goalDir, step, detail, id) {
  mkdirSync(goalDir, { recursive: true });
  const file = outputPath(goalDir, "decisions.jsonl");
  detail = redact(String(detail)).text;
  if (id && existsSync(file) && readFileSync(file, "utf8").includes(`"id":${JSON.stringify(id)}`)) return;
  appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), id, step, detail }) + "\n");
}
