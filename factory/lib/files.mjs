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

/** A repository path with forward slashes and no leading "./". */
export const normal = (path) => String(path).replaceAll("\\", "/").replace(/^\.\//, "");
/** Is this file one of the scope's paths, or inside one of its folders? */
export const inScope = (file, scope) => scope.map(normal).some((s) => normal(file) === s || normal(file).startsWith(s.endsWith("/") ? s : `${s}/`));
/** Do two lists of paths share a file or folder? */
export const overlaps = (a, b) => a.some((x) => inScope(x, b)) || b.some((x) => inScope(x, a));
