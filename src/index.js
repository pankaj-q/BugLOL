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
  success: "🎉 Congratulations, App Pro coder bn gye he",
  error: "🐛 well well well , Me hu bug !",
  port: "🚧 Port is busy. jaise wo busy rhti he - chal doosra try krle.",
});

const RESET = "\x1b[0m";
const DIM = "\x1b[2m";

/** Status header styles: green for success, red for error, amber for port busy. */
export const STATUS = Object.freeze({
  success: { color: "\x1b[1;92m", label: "SUCCESS", hint: "code finished cleanly" },
  error: { color: "\x1b[1;91m", label: "ERROR", hint: "code crashed" },
  port: { color: "\x1b[1;93m", label: "PORT BUSY", hint: "port already in use" },
});

/**
 * Colored status line printed above the GIF, e.g. `● SUCCESS  code finished cleanly`.
 *
 * @param {string} kind
 * @returns {string}
 */
export function headerText(kind) {
  const style = STATUS[kind];
  if (!style) return "";
  return `\n${style.color}● ${style.label}${RESET} ${DIM}${style.hint}${RESET}\n`;
}

/**
 * Colored caption printed below the GIF, matching the status color.
 *
 * @param {string} kind
 * @returns {string}
 */
export function captionText(kind) {
  const style = STATUS[kind];
  if (!style) return "";
  return `${style.color}${MESSAGES[kind]}${RESET}\n`;
}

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

    try {
      stream.write(headerText(kind));
    } catch {
      // ignore broken streams
    }

    await renderGif(path, { ...options, stream, env });

    try {
      stream.write(captionText(kind));
    } catch {
      // ignore broken streams
    }
  } catch {
    // This package must never break the user's process.
  }
}
