import { test } from "node:test";
import assert from "node:assert/strict";
import { codeSite, describeError } from "../ui/report.ts";

test("registro R1 · a web error is reported as its type, a short message and the bundled code site only", () => {
  const e = new TypeError("x is undefined");
  e.stack = "TypeError: x is undefined\n    at Dock (http://tauri.localhost/assets/index-3f9a.js:12:345)\n    at render (http://tauri.localhost/assets/vendor.js:1:2)";
  assert.deepEqual(describeError(e), { msg: "TypeError: x is undefined", site: "index-3f9a.js:12:345" });
  assert.equal(codeSite("at f (http://localhost:5173/src/taskbar/Taskbar.tsx?t=123:44:9)"), "Taskbar.tsx:44:9");
  assert.equal(codeSite(undefined), undefined);
  assert.equal(describeError("texto").msg, "texto");
  assert.equal(describeError(new Error("a".repeat(900))).msg.length, 300);
});
