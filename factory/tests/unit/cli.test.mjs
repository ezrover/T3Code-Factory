import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveT3 } from "../../lib/cli.mjs";

const W = (p) => p.split("/").join(String.fromCharCode(92));
const exe = W("C:/Users/x/.t3/runtime/versions/1.0.0/t3.exe");
const shim = `@echo off
"${exe}" %*`;
test("a Windows .cmd shim resolves to the executable it wraps", () => {
  assert.equal(resolveT3("t3", { platform: "win32", where: () => W("C:/bin/t3.cmd"), read: () => shim }), exe);
});
test("other platforms and explicit paths are left alone", () => {
  assert.equal(resolveT3("t3", { platform: "linux" }), "t3");
  assert.equal(resolveT3("/x/t3.mjs", { platform: "win32" }), "/x/t3.mjs");
});
test("a shim with no executable inside is reported", () => {
  assert.throws(() => resolveT3("t3", { platform: "win32", where: () => W("C:/bin/t3.cmd"), read: () => "@node %*" }), /--t3/);
});

test("a step calls the server's own CLI: directly for the standalone binary, through the server script under Electron", async () => {
  const { selfCli } = await import("../../lib/cli.mjs");
  assert.deepEqual(selfCli(["thread", "list"], { execPath: "t3", argv: ["t3", "serve"], versions: {} }), ["t3", ["thread", "list"]]);
  assert.deepEqual(selfCli(["thread", "list"], { execPath: "app.exe", argv: ["app.exe", "bin.mjs"], versions: { electron: "1" } }), ["app.exe", ["bin.mjs", "thread", "list"]]);
});
