#!/usr/bin/env node
// F-603, F-605: judge a harness proposal and write the result inside a goal folder, never in the harness repository.
// Usage: node factory/evaluate-proposal.mjs <cases.mjs> --goal-dir <dir> --agents <harness repository>
// <cases.mjs> exports `cases`, `compatible` and `loads` as lib/proposals.mjs describes them.
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { evaluateProposal } from "./lib/proposals.mjs";
import { assertProposalPath } from "./lib/harness.mjs";
import { options, reportFailure } from "./lib/cli.mjs";

try {
  const [file, ...rest] = process.argv.slice(2);
  const value = options(rest, ["goal-dir", "agents"]);
  if (!file || !value("--goal-dir") || !value("--agents")) {
    console.error("usage: node factory/evaluate-proposal.mjs <cases.mjs> --goal-dir <dir> --agents <harness repository>");
    process.exit(2);
  }
  const goalDir = resolve(value("--goal-dir"));
  const out = join(goalDir, "proposals", `${basename(file, ".mjs")}.json`);
  assertProposalPath(out, goalDir, resolve(value("--agents")));
  const result = evaluateProposal(await import(pathToFileURL(resolve(file)).href));
  mkdirSync(join(goalDir, "proposals"), { recursive: true });
  writeFileSync(out, JSON.stringify(result, null, 2) + "\n");
  console.log(`${result.adoptable ? "Adoptable" : "Not adoptable"}: ${result.reason}\n${out}`);
  process.exit(result.adoptable ? 0 : 1);
} catch (error) { reportFailure(error); }
