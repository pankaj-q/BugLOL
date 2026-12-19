// OS image-viewer fallback for terminals that cannot render inline images.
// Keeps the real animated GIF crisp by opening it with the system's default
// viewer instead of downscaling it into half-block art.

import { spawn } from "node:child_process";

const OFF_VALUES = new Set(["0", "false", "off", "no", "none", "disabled"]);

/**
 * Whether the OS viewer fallback is enabled.
 * Defaults to enabled; disable with `BUGLOL_VIEWER=0` or `"viewer": false`.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ viewer?: boolean }} [config]
 * @returns {boolean}
 */
export function viewerEnabled(env = process.env, config) {
  if (config && config.viewer === false) return false;
  const raw = env.BUGLOL_VIEWER;
  if (raw === undefined || raw === "") return true;
  return !OFF_VALUES.has(String(raw).trim().toLowerCase());
}

/**
 * True when this machine can plausibly open a local GUI viewer.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {NodeJS.Platform} [platform]
 * @returns {boolean}
 */
export function canOpenViewer(env = process.env, platform = process.platform) {
  if (!viewerEnabled(env)) return false;
  if (env.SSH_CONNECTION || env.SSH_TTY || env.SSH_CLIENT) return false;

  const ci = env.CI;
  if (typeof ci === "string" && ci !== "" && ci !== "0" && ci.toLowerCase() !== "false") {
    return false;
  }
  if (typeof env.NO_COLOR === "string" && env.NO_COLOR !== "") return false;

  if (platform === "darwin" || platform === "win32") return true;
  if (platform === "linux") return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
  return false;
}

/**
 * Command used to open an image file with the OS default viewer.
 *
 * @param {string} gifPath
 * @param {NodeJS.Platform} [platform]
 * @returns {{ command: string, args: string[] } | null}
 */
export function viewerCommand(gifPath, platform = process.platform) {
  if (platform === "darwin") return { command: "open", args: [gifPath] };
  if (platform === "win32") return { command: "cmd", args: ["/c", "start", "", gifPath] };
  if (platform === "linux") return { command: "xdg-open", args: [gifPath] };
  return null;
}

/**
 * Fire-and-forget open of the original GIF. Returns false when skipped or
 * when spawning failed, so callers can fall back to half-block rendering.
 *
 * @param {string} gifPath
 * @param {{
 *   env?: NodeJS.ProcessEnv,
 *   config?: { viewer?: boolean },
 *   platform?: NodeJS.Platform,
 *   spawnImpl?: typeof spawn,
 * }} [options]
 * @returns {boolean}
 */
export function openInViewer(gifPath, options = {}) {
  try {
    const env = options.env ?? process.env;
    const platform = options.platform ?? process.platform;
    if (!viewerEnabled(env, options.config)) return false;
    if (!canOpenViewer(env, platform)) return false;

    const target = viewerCommand(gifPath, platform);
    if (!target) return false;

    const spawnImpl = options.spawnImpl ?? spawn;
    const child = spawnImpl(target.command, target.args, {
      detached: true,
      stdio: "ignore",
      env,
    });
    if (child && typeof child.on === "function") {
      child.on("error", () => {});
    }
    if (child && typeof child.unref === "function") child.unref();
    return true;
  } catch {
    return false;
  }
}
