import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  DEFAULT_CONFIG,
  isEnabledFor,
  isSilent,
  loadConfig,
  normalizeConfig,
  runningAfterMs,
} from "../src/config.js";

const tty = { isTTY: true };
const pipe = { isTTY: false };

function tempDirWithConfig(contents) {
  const dir = mkdtempSync(join(tmpdir(), "buglol-config-"));
  writeFileSync(join(dir, ".buglolrc.json"), contents);
  return dir;
}

test("missing config file falls back to defaults", () => {
  const dir = mkdtempSync(join(tmpdir(), "buglol-config-"));
  assert.deepEqual(loadConfig(dir), DEFAULT_CONFIG);
});

test("partial config merges over defaults", () => {
  const dir = tempDirWithConfig(JSON.stringify({ error: false }));
  assert.deepEqual(loadConfig(dir), { ...DEFAULT_CONFIG, error: false });
});

test("invalid JSON falls back to defaults without throwing", () => {
  const dir = tempDirWithConfig("{ not json");
  assert.deepEqual(loadConfig(dir), DEFAULT_CONFIG);
});

test("wrong types and unknown keys are ignored", () => {
  assert.deepEqual(
    normalizeConfig({ enabled: "yes", error: 0, extra: true }),
    DEFAULT_CONFIG,
  );
  assert.deepEqual(normalizeConfig(null), DEFAULT_CONFIG);
  assert.deepEqual(normalizeConfig([1, 2]), DEFAULT_CONFIG);
});

test("viewer config flag is normalized and can be disabled", () => {
  assert.equal(DEFAULT_CONFIG.viewer, true);
  assert.equal(normalizeConfig({ viewer: false }).viewer, false);
  assert.equal(normalizeConfig({ viewer: "no" }).viewer, true);
});

test("isEnabledFor respects master switch and per-kind flag", () => {
  assert.equal(isEnabledFor(DEFAULT_CONFIG, "success"), true);
  assert.equal(isEnabledFor({ ...DEFAULT_CONFIG, enabled: false }, "success"), false);
  assert.equal(isEnabledFor({ ...DEFAULT_CONFIG, port: false }, "port"), false);
  assert.equal(isEnabledFor({ ...DEFAULT_CONFIG, port: false }, "error"), true);
});

test("isSilent suppresses in CI, NO_COLOR, BUGLOL_DISABLED, non-TTY", () => {
  assert.equal(isSilent({}, tty), false);
  assert.equal(isSilent({ CI: "true" }, tty), true);
  assert.equal(isSilent({ CI: "1" }, tty), true);
  assert.equal(isSilent({ CI: "false" }, tty), false);
  assert.equal(isSilent({ NO_COLOR: "1" }, tty), true);
  assert.equal(isSilent({ NO_COLOR: "" }, tty), false);
  assert.equal(isSilent({ BUGLOL_DISABLED: "1" }, tty), true);
  assert.equal(isSilent({ BUGLOL_DISABLED: "0" }, tty), false);
  assert.equal(isSilent({}, pipe), true);
  assert.equal(isSilent({}, undefined), true);
});

test("runningAfterMs parses grace period and supports disabling", () => {
  assert.equal(runningAfterMs({}), 2000);
  assert.equal(runningAfterMs({ BUGLOL_RUNNING_AFTER_MS: "500" }), 500);
  assert.equal(runningAfterMs({ BUGLOL_RUNNING_AFTER_MS: "0" }), 0);
  assert.equal(runningAfterMs({ BUGLOL_RUNNING_AFTER_MS: "off" }), 0);
  assert.equal(runningAfterMs({ BUGLOL_RUNNING_AFTER_MS: "nope" }), 2000);
});
