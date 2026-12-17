// Configuration + environment silencing checks. Never throws.

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** @typedef {{ enabled: boolean, success: boolean, error: boolean, port: boolean, position: "bottom" | "top" }} Config */

const CONFIG_FILE = ".gifrunrc.json";
const BOOLEAN_KEYS = ["enabled", "success", "error", "port"];
const POSITIONS = ["bottom", "top"];

/** @type {Config} */
export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  success: true,
  error: true,
  port: true,
  position: "bottom",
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
  if (typeof input.position === "string" && POSITIONS.includes(input.position)) {
    config.position = input.position;
  }
  return config;
}

/**
 * Load config from optional `.gifrunrc.json` in `cwd`, merged over defaults.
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
 * True when output should be suppressed: CI, NO_COLOR, non-TTY, GIFRUN_DISABLED.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ isTTY?: boolean }} [stream]
 * @returns {boolean}
 */
export function isSilent(env = process.env, stream = process.stdout) {
  if (isTruthyEnv(env.GIFRUN_DISABLED)) return true;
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
