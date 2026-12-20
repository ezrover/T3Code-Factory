// Harness improvement loop (F-605, factory.md 13.4): evaluate a proposal against old and new behaviour. Plain Node.
/**
 * cases: [{ name, run: (variant) => outcome }] where variant is "old" or "new". A proposal is adoptable only if
 * it fixes at least one case, regresses none, is compatible with the runtime, and the runtime loads it.
 */
export function evaluateProposal({ cases, compatible, loads }) {
  if (!compatible.ok) return { adoptable: false, reason: `incompatible: ${compatible.reason}` };
  if (!loads.ok) return { adoptable: false, reason: `the runtime did not load it: ${loads.reason}` };
  const rows = cases.map((c) => ({ name: c.name, old: c.run("old"), neu: c.run("new") }));
  const regressed = rows.filter((r) => r.old === "pass" && r.neu !== "pass");
  const fixed = rows.filter((r) => r.old !== "pass" && r.neu === "pass");
  if (regressed.length) return { adoptable: false, reason: `regresses ${regressed.map((r) => r.name).join(", ")}`, rows };
  if (!fixed.length) return { adoptable: false, reason: "improves nothing measurable", rows };
  return { adoptable: true, reason: `fixes ${fixed.map((r) => r.name).join(", ")} with no regression`, rows };
}
