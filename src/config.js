// Configuration + environment silencing checks. Never throws.

/** @typedef {{ enabled: boolean, success: boolean, error: boolean, port: boolean, position: "bottom" | "top" }} Config */

/** @type {Config} */
export const DEFAULT_CONFIG = Object.freeze({
  enabled: true,
  success: true,
  error: true,
  port: true,
  position: "bottom",
});

/**
 * Load config from optional `.gifrunrc.json`, merged over defaults.
 * Invalid/missing files fall back to defaults — never throws.
 *
 * @param {string} [cwd]
 * @returns {Config}
 */
export function loadConfig(cwd = process.cwd()) {
  // TODO: read and validate `.gifrunrc.json`.
  void cwd;
  return { ...DEFAULT_CONFIG };
}

/**
 * True when output should be suppressed (CI, NO_COLOR, non-TTY, GIFRUN_DISABLED).
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {NodeJS.WriteStream} [stream]
 * @returns {boolean}
 */
export function isSilent(env = process.env, stream = process.stdout) {
  // TODO: implement env/TTY checks.
  void env;
  void stream;
  return false;
}
