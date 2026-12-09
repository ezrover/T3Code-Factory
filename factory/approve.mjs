#!/usr/bin/env node
// Standing approval for a recurring or webhook template (F-802). Running this IS the owner's approval.
// Usage: node factory/approve.mjs <template> [--t3 <t3 binary or t3.mjs>] [--base-dir <T3 home>]
import { execFileSync } from "node:child_process";
import { resolveT3 } from "./lib/cli.mjs";
import { resolveTemplate, templateHashOf } from "./lib/schedule.mjs";
import { readSettingsFromDefaultBranch } from "./lib/git.mjs";

const [name, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : d; };
if (!name) { console.error("usage: node factory/approve.mjs <template> [--t3 <binary>] [--base-dir <dir>]"); process.exit(2); }
const t3 = resolveT3(opt("--t3", "t3"));
const base = opt("--base-dir");
const cli = (...args) => {
  const all = [...args, ...(base ? ["--base-dir", base] : [])];
  return /\.m?js$/.test(t3) ? execFileSync(process.execPath, [t3, ...all], { encoding: "utf8" }) : execFileSync(t3, all, { encoding: "utf8" });
};
try {
  const entries = JSON.parse(cli("workflow", "store", "list", `factory/templates/${name}`, "--json"));
  let value = entries.find((e) => e.key === `factory/templates/${name}`)?.value;
  if (value === undefined) throw new Error(`no template stored at factory/templates/${name}`);
  if (typeof value === "string") value = JSON.parse(value);
  const template = resolveTemplate({ kind: "approve", template: name }, { [name]: value });
  if (!Array.isArray(template.fileScope) || template.fileScope.length === 0) throw new Error("the template needs a fileScope before it can be approved");
  const approvedBase = execFileSync("git", ["rev-parse", "--verify", template.baseBranch], { cwd: template.projectPath, encoding: "utf8" }).trim();
  const { approvalDays } = readSettingsFromDefaultBranch(template.projectPath).limits;
  const approval = { templateHash: templateHashOf(template), approvedAt: new Date().toISOString(), approvedBase, scope: template.fileScope };
  cli("workflow", "store", "set", `factory/approvals/${name}`, JSON.stringify(JSON.stringify(approval)));
  console.log(`Approved "${name}" for ${approvalDays} days at ${approvedBase.slice(0, 8)}, scope: ${template.fileScope.join(", ")}`);
} catch (e) { console.error(e.message); process.exit(1); }
