// One-time editor setup: enable VS Code / Cursor inline terminal images so the
// native crisp frame renderer works without opening an external viewer.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { appSettingsFiles, parseJsonc } from "./native.js";

const ENABLE_KEY = "terminal.integrated.enableImages";
const GPU_KEY = "terminal.integrated.gpuAcceleration";

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function setJsonProperty(text, key, valueText) {
  const pattern = new RegExp(
    `("${escapeRegExp(key)}"\\s*:\\s*)(true|false|"(?:\\\\.|[^"\\\\])*"|-?\\d+(?:\\.\\d+)?)`,
  );
  if (pattern.test(text)) return text.replace(pattern, `$1${valueText}`);

  const close = text.lastIndexOf("}");
  if (close === -1) throw new Error("invalid JSONC object");
  const copy = text.slice(0, close);
  const trimmed = copy.replace(/\s+$/, "");
  const body = copy
    .slice(copy.indexOf("{") + 1)
    .replace(/\/\/[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .trim();
  const needsComma = body.length > 0 && !trimmed.endsWith(",");
  const indent = text.match(/\n([ \t]+)"/)?.[1] ?? "  ";
  const insertion = `${needsComma ? "," : ""}\n${indent}"${key}": ${valueText}\n`;
  return copy + insertion + text.slice(close);
}

/**
 * Merge the image-enabling settings into one settings.json file, preserving
 * JSONC comments and unrelated settings where possible. Never throws.
 *
 * @param {string} file
 * @returns {{ file: string, changed: boolean, error?: string }}
 */
export function applyCrispSettings(file) {
  try {
    let original = "";
    try {
      original = readFileSync(file, "utf8");
    } catch {
      original = "";
    }

    const base = original.trim() ? original : "{\n}\n";
    const parsed = parseJsonc(base);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { file, changed: false, error: "settings file is not a JSON object" };
    }

    let updated = setJsonProperty(base, ENABLE_KEY, "true");
    updated = setJsonProperty(updated, GPU_KEY, '"auto"');

    const check = parseJsonc(updated);
    if (!check || check[ENABLE_KEY] !== true || check[GPU_KEY] !== "auto") {
      updated = JSON.stringify({ ...parsed, [ENABLE_KEY]: true, [GPU_KEY]: "auto" }, null, 2) + "\n";
    }
    if (!updated.endsWith("\n")) updated += "\n";

    const changed = updated !== original;
    if (changed) {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, updated);
    }
    return { file, changed };
  } catch (error) {
    return { file, changed: false, error: error?.message ?? String(error) };
  }
}

function defaultSettingsFile(env, files) {
  const hint = [
    env.VSCODE_IPC_HOOK_CLI,
    env.VSCODE_CWD,
    env.VSCODE_AMD_ENTRYPOINT,
    env.CURSOR_TRACE_ID,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (hint.includes("windsurf")) return files[2];
  if (hint.includes("cursor")) return files[0];
  return files[1];
}

/**
 * Enable crisp inline images in every installed VS Code-compatible editor's
 * user settings. Creates the default editor settings file when none exists.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Array<{ file: string, changed: boolean, error?: string }>}
 */
export function enableEditorImages(env = process.env) {
  const files = appSettingsFiles(env);
  const existing = files.filter((file) => existsSync(file));
  const targets = existing.length > 0 ? existing : [defaultSettingsFile(env, files)];
  return targets.map((file) => applyCrispSettings(file));
}
