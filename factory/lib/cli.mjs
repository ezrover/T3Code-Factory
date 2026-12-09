// On Windows `t3` is usually a .cmd shim, which execFile cannot start. Resolve it to the executable it wraps.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export function resolveT3(name = "t3", { platform = process.platform, where = (n) => execFileSync("where", [n], { encoding: "utf8" }), read = (p) => readFileSync(p, "utf8") } = {}) {
  if (platform !== "win32" || (name !== "t3" && !/\.cmd$/i.test(name))) return name;
  const found = /\.cmd$/i.test(name) ? name : where(name).split(/\r?\n/).map((l) => l.trim()).find((l) => /\.(exe|cmd)$/i.test(l));
  if (!found) return name;
  if (/\.exe$/i.test(found)) return found;
  const exe = /"([^"%]+\.exe)"/i.exec(read(found));
  if (!exe) throw new Error(`cannot find the t3 executable inside ${found}; pass --t3 <path to t3.exe>`);
  return exe[1];
}

/** How a workflow step calls the server's own CLI. In the desktop app the executable is Electron, which needs the server script first. */
export const selfCli = (args, proc = process) => [proc.execPath, proc.versions.electron ? [proc.argv[1], ...args] : args];
