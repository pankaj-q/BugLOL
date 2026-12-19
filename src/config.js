// Configuration + environment silencing checks. Never throws.

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** @typedef {{ enabled: boolean, success: boolean, error: boolean, port: boolean, viewer: boolean }} Config */

const CONFIG_FILE = ".buglolrc.json";
const BOOLEAN_KEYS = ["enabled", "success", "error", "port", "viewer"];
const DEFAULT_RUNNING_AFTER_MS = 2000;

/**
 * How long a still-running process waits before being treated as a successful
 * long-running process (e.g. a dev server). `0` disables the early reaction.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {number}
 */
export function runningAfterMs(env = process.env) {
  const raw = env.BUGLOL_RUNNING_AFTER_MS;
  if (raw === undefined || raw === "") return DEFAULT_RUNNING_AFTER_MS;
  const text = String(raw).trim().toLowerCase();
  if (["0", "off", "false", "no", "none"].includes(text)) return 0;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_RUNNING_AFTER_MS;
  return Math.floor(value);
}

/** @type {Config} */
export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  success: true,
  error: true,
  port: true,
  viewer: true,
});

/**
 * Validate raw parsed JSON against defaults. Unknown keys and wrong types are
 * ignored; never throws.
 *
 * @param {unknown} raw
 * @returns {Config}
 */
export function normalizeConfig(raw) {
  /** @type {Config} */
  const config = { ...DEFAULT_CONFIG };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return config;

  const input = /** @type {Record<string, unknown>} */ (raw);
  for (const key of BOOLEAN_KEYS) {
    if (typeof input[key] === "boolean") config[key] = input[key];
  }
  return config;
}

/**
 * Load config from optional `.buglolrc.json` in `cwd`, merged over defaults.
 * Missing/invalid files fall back to defaults — never throws.
 *
 * @param {string} [cwd]
 * @returns {Config}
 */
export function loadConfig(cwd = process.cwd()) {
  try {
    const text = readFileSync(join(cwd, CONFIG_FILE), "utf8");
    return normalizeConfig(JSON.parse(text));
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

/**
 * @param {string | undefined} value
 * @returns {boolean}
 */
function isTruthyEnv(value) {
  if (typeof value !== "string" || value === "") return false;
  return value !== "0" && value.toLowerCase() !== "false";
}

/**
 * True when output should be suppressed: CI, NO_COLOR, non-TTY, BUGLOL_DISABLED.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ isTTY?: boolean }} [stream]
 * @returns {boolean}
 */
export function isSilent(env = process.env, stream = process.stdout) {
  if (isTruthyEnv(env.BUGLOL_DISABLED)) return true;
  if (isTruthyEnv(env.CI)) return true;
  if (typeof env.NO_COLOR === "string" && env.NO_COLOR !== "") return true;
  return !stream?.isTTY;
}

/**
 * Whether the given outcome kind should produce a reaction under `config`.
 *
 * @param {Config} config
 * @param {"success" | "error" | "port"} kind
 * @returns {boolean}
 */
export function isEnabledFor(config, kind) {
  return Boolean(config.enabled && config[kind]);
}
