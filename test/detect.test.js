import test from "node:test";
import assert from "node:assert/strict";

import { classify, isPortBusy } from "../src/detect.js";

test("exit 0 -> success", () => {
  assert.equal(classify({ code: 0, stderr: "" }), "success");
});

test("non-zero exit -> error", () => {
  assert.equal(classify({ code: 1, stderr: "boom" }), "error");
  assert.equal(classify({ code: 127 }), "error");
});

test("EADDRINUSE in stderr -> port", () => {
  assert.equal(classify({ code: 1, stderr: "Error: listen EADDRINUSE: address already in use :::3000" }), "port");
});

test("port takes priority over non-zero exit and casing", () => {
  assert.equal(classify({ code: 1, stderr: "Address Already In Use" }), "port");
});

test("spawn error with EADDRINUSE code -> port", () => {
  assert.equal(classify({ code: null, error: { code: "EADDRINUSE", message: "listen failed" } }), "port");
});

test("spawn error (e.g. ENOENT) -> error", () => {
  assert.equal(classify({ code: null, error: { code: "ENOENT", message: "spawn node ENOENT" } }), "error");
});

test("user cancel signals stay silent", () => {
  assert.equal(classify({ code: null, signal: "SIGINT" }), null);
  assert.equal(classify({ code: null, signal: "SIGTERM" }), null);
});

test("other kill signals -> error", () => {
  assert.equal(classify({ code: null, signal: "SIGKILL" }), "error");
});

test("empty / unknown outcome -> null", () => {
  assert.equal(classify(), null);
  assert.equal(classify({}), null);
  assert.equal(classify({ code: null, signal: null }), null);
});

test("isPortBusy handles non-strings", () => {
  assert.equal(isPortBusy(undefined), false);
  assert.equal(isPortBusy(123), false);
  assert.equal(isPortBusy("EADDRINUSE"), true);
});
