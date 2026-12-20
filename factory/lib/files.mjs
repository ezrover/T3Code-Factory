import { lstatSync } from "node:fs";
import { relative, resolve, isAbsolute, sep } from "node:path";

/** Refuse redirected output, including dangling links, before creating any directories. */
export function outputPath(root, ...parts) {
  const target = resolve(root, ...parts);
  const rel = relative(root, target);
  if (!rel || isAbsolute(rel) || rel.split(sep).includes("..")) throw new Error("Output path escapes its folder.");
  let current = resolve(root);
  if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("Refusing to write through a linked output folder.");
  for (const part of rel.split(sep)) {
    current = resolve(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1)) throw new Error(`Refusing to write through a link at ${current}`);
  }
  return target;
}
