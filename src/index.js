// Public API. Orchestrates config + rendering. Never throws into user code.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { isEnabledFor, isSilent, loadConfig } from "./config.js";
import { renderGif } from "./render.js";

const ASSET_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "assets");

/** @typedef {"success" | "error" | "port"} Kind */

/** @type {Readonly<Record<Kind, string>>} */
export const ASSETS = Object.freeze({
  success: "success.gif",
  error: "error.gif",
  port: "port.gif",
});

/** @type {Readonly<Record<Kind, string>>} */
export const MESSAGES = Object.freeze({
  success: "🎉 Congratulations, your code is running!",
  error: "🐛 Mein bug hoon re!",
  port: "🚧 Port is busy. Try a different port.",
});

/**
 * Absolute path to the GIF for a reaction kind, or null for unknown kinds.
 *
 * @param {string} kind
 * @returns {string | null}
 */
export function assetPath(kind) {
  if (typeof kind !== "string" || !Object.hasOwn(ASSETS, kind)) return null;
  return join(ASSET_DIR, ASSETS[kind]);
}

/**
 * React to a process outcome by showing the matching GIF + message.
 * Silent when disabled, in CI, when NO_COLOR is set, or when output is not a TTY.
 *
 * @param {Kind} kind
 * @param {{
 *   cwd?: string,
 *   env?: NodeJS.ProcessEnv,
 *   stream?: NodeJS.WriteStream,
 *   config?: import("./config.js").Config,
 *   maxCols?: number,
 *   maxLines?: number,
 *   maxDurationMs?: number,
 *   sleep?: (ms: number) => Promise<void>,
 * }} [options]
 * @returns {Promise<void>}
 */
export async function react(kind, options = {}) {
  try {
    const path = assetPath(kind);
    if (!path) return;

    const stream = options.stream ?? process.stdout;
    const env = options.env ?? process.env;
    const config = options.config ?? loadConfig(options.cwd);

    if (!isEnabledFor(config, kind)) return;
    if (isSilent(env, stream)) return;

    await renderGif(path, { ...options, stream });
    try {
      stream.write(`\n${MESSAGES[kind]}\n`);
    } catch {
      // ignore broken streams
    }
  } catch {
    // This package must never break the user's process.
  }
}
