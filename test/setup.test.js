import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { appSettingsFiles, parseJsonc } from "../src/native.js";
import { applyCrispSettings, enableEditorImages } from "../src/setup.js";

test("parseJsonc handles comments and trailing commas", () => {
  const parsed = parseJsonc('{\n // hi\n "a": 1, /* x */\n "b": 2,\n}');
  assert.deepEqual(parsed, { a: 1, b: 2 });
  assert.equal(parseJsonc("{ broken"), null);
});

test("applyCrispSettings creates a settings file with both keys", () => {
  const dir = mkdtempSync(join(tmpdir(), "buglol-setup-"));
  const file = join(dir, "nested", "User", "settings.json");
  const result = applyCrispSettings(file);
  assert.equal(result.changed, true);
  assert.equal(result.error, undefined);
  const parsed = parseJsonc(readFileSync(file, "utf8"));
  assert.equal(parsed["terminal.integrated.enableImages"], true);
  assert.equal(parsed["terminal.integrated.gpuAcceleration"], "auto");

  const again = applyCrispSettings(file);
  assert.equal(again.changed, false);
});

test("applyCrispSettings preserves comments and unrelated settings", () => {
  const dir = mkdtempSync(join(tmpdir(), "buglol-setup-"));
  const file = join(dir, "settings.json");
  writeFileSync(
    file,
    '{\n  // my theme\n  "workbench.colorTheme": "Default Dark+",\n  "terminal.integrated.gpuAcceleration": "off",\n}\n',
  );
  const result = applyCrispSettings(file);
  assert.equal(result.changed, true);
  const text = readFileSync(file, "utf8");
  assert.ok(text.includes("// my theme"));
  assert.match(text, /"workbench\.colorTheme": "Default Dark\+"/);
  const parsed = parseJsonc(text);
  assert.equal(parsed["terminal.integrated.enableImages"], true);
  assert.equal(parsed["terminal.integrated.gpuAcceleration"], "auto");
});

test("applyCrispSettings reports invalid JSON object without throwing", () => {
  const dir = mkdtempSync(join(tmpdir(), "buglol-setup-"));
  const file = join(dir, "settings.json");
  writeFileSync(file, "[]");
  const result = applyCrispSettings(file);
  assert.equal(result.changed, false);
  assert.ok(result.error);
});

test("appSettingsFiles honors HOME for tests and portable installs", () => {
  const home = mkdtempSync(join(tmpdir(), "buglol-home-"));
  const files = appSettingsFiles({ HOME: home, APPDATA: home });
  assert.equal(files.length, 3);
  assert.ok(files.every((file) => file.startsWith(home)));
});

test("enableEditorImages updates existing editors and creates a default when none exist", () => {
  const home = mkdtempSync(join(tmpdir(), "buglol-home-"));
  const env = { HOME: home, APPDATA: home };
  const files = appSettingsFiles(env);

  // No existing editor settings: creates exactly one default file.
  const created = enableEditorImages(env);
  assert.equal(created.length, 1);
  assert.equal(created[0].changed, true);
  assert.ok(existsSync(created[0].file));
  assert.equal(parseJsonc(readFileSync(created[0].file, "utf8"))["terminal.integrated.enableImages"], true);

  // Existing settings for another editor: updates every existing one.
  mkdirSync(dirname(files[0]), { recursive: true });
  writeFileSync(files[0], '{\n  "editor.tabSize": 2\n}\n');
  const updated = enableEditorImages(env);
  assert.equal(updated.length, 2);
  assert.ok(updated.some((r) => r.file === files[0] && r.changed === true));
  assert.equal(readFileSync(files[0], "utf8").includes("editor.tabSize"), true);
});
