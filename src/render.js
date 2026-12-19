// Terminal rendering: half-block ANSI GIF animation.
// Truecolor terminals get 24-bit colors; everything else falls back to xterm-256.
// Transparent GIF pixels stay transparent.

import { readFileSync } from "node:fs";
import { parseGIF, decompressFrames } from "gifuct-js";

import {
  cursorBelow,
  detectImageProtocol,
  itermSequence,
  kittyAnimatedSequence,
  kittyStaticSequence,
  nativeBox,
  xtermFrameSequence,
  xtermImageId,
} from "./native.js";
import { openInViewer } from "./viewer.js";

export const MAX_COLS = 90;
export const MAX_LINES = 45;
export const MAX_DURATION_MS = 2000;
const SHARPEN_AMOUNT = 0.7;

const HIDE_CURSOR = "\x1b[?25l";
const SHOW_CURSOR = "\x1b[?25h";
const RESET = "\x1b[0m";
const BG_DEFAULT = "\x1b[49m";
const ALPHA_CUTOFF = 48;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const TRUE_COLOR_TERM_PROGRAMS = new Set([
  "iterm.app",
  "wezterm",
  "vscode",
  "ghostty",
  "hyper",
  "tabby",
  "rio",
  "windows_terminal",
]);

/**
 * Decide between 24-bit color and xterm-256 based on terminal environment.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {"truecolor" | "256"}
 */
export function detectColorMode(env = process.env) {
  const colorterm = String(env.COLORTERM ?? "").toLowerCase();
  if (colorterm.includes("truecolor") || colorterm.includes("24bit")) return "truecolor";

  const term = String(env.TERM ?? "").toLowerCase();
  if (/(truecolor|direct|kitty|alacritty|wezterm|ghostty|foot)/.test(term)) return "truecolor";

  const program = String(env.TERM_PROGRAM ?? "").toLowerCase();
  if (TRUE_COLOR_TERM_PROGRAMS.has(program)) return "truecolor";
  if (env.WT_SESSION) return "truecolor";
  const vte = Number(env.VTE_VERSION);
  if (Number.isFinite(vte) && vte >= 3600) return "truecolor";

  return "256";
}

const CUBE_LEVELS = [0, 95, 135, 175, 215, 255];

function nearestCubeLevel(value) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < CUBE_LEVELS.length; i++) {
    const dist = Math.abs(CUBE_LEVELS[i] - value);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Map an RGB color to the nearest xterm-256 palette index (color cube or
 * grayscale ramp; the theme-dependent first 16 colors are avoided).
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {number}
 */
export function rgbToAnsi256(r, g, b) {
  const ri = nearestCubeLevel(r);
  const gi = nearestCubeLevel(g);
  const bi = nearestCubeLevel(b);
  const cubeIndex = 16 + 36 * ri + 6 * gi + bi;
  const cr = CUBE_LEVELS[ri];
  const cg = CUBE_LEVELS[gi];
  const cb = CUBE_LEVELS[bi];
  const cubeDist = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;

  const avg = (r + g + b) / 3;
  const grayStep = Math.max(0, Math.min(23, Math.round((avg - 8) / 10)));
  const grayLevel = 8 + 10 * grayStep;
  const grayDist = (r - grayLevel) ** 2 + (g - grayLevel) ** 2 + (b - grayLevel) ** 2;

  return grayDist < cubeDist ? 232 + grayStep : cubeIndex;
}

/**
 * Decode a GIF buffer into fully composited RGBA frames (disposal handled).
 *
 * @param {Uint8Array | ArrayBuffer} buffer
 * @returns {{ width: number, height: number, frames: Array<{ rgba: Uint8ClampedArray, delay: number }> }}
 */
export function decodeGif(buffer) {
  const gif = parseGIF(buffer);
  const width = gif.lsd.width;
  const height = gif.lsd.height;
  const decoded = decompressFrames(gif, true);

  const canvas = new Uint8ClampedArray(width * height * 4);
  const frames = [];
  let prevDisposal = 0;
  let prevRect = null;
  let saved = null;

  for (const frame of decoded) {
    const { left, top, width: fw, height: fh } = frame.dims;

    if (prevDisposal === 2 && prevRect) {
      clearRect(canvas, width, height, prevRect);
    } else if (prevDisposal === 3 && saved) {
      canvas.set(saved);
    }
    if (frame.disposalType === 3) saved = new Uint8ClampedArray(canvas);

    const patch = frame.patch;
    for (let y = 0; y < fh; y++) {
      const cy = top + y;
      if (cy < 0 || cy >= height) continue;
      for (let x = 0; x < fw; x++) {
        const cx = left + x;
        if (cx < 0 || cx >= width) continue;
        const si = (y * fw + x) * 4;
        if (patch[si + 3] === 0) continue;
        const di = (cy * width + cx) * 4;
        canvas[di] = patch[si];
        canvas[di + 1] = patch[si + 1];
        canvas[di + 2] = patch[si + 2];
        canvas[di + 3] = patch[si + 3];
      }
    }

    frames.push({ rgba: new Uint8ClampedArray(canvas), delay: clampDelay(frame.delay) });
    prevDisposal = frame.disposalType;
    prevRect = { left, top, width: fw, height: fh };
  }

  return { width, height, frames };
}

function clearRect(canvas, width, height, rect) {
  const x0 = Math.max(0, rect.left);
  const y0 = Math.max(0, rect.top);
  const x1 = Math.min(width, rect.left + rect.width);
  const y1 = Math.min(height, rect.top + rect.height);
  for (let y = y0; y < y1; y++) {
    const start = (y * width + x0) * 4;
    canvas.fill(0, start, start + (x1 - x0) * 4);
  }
}

function clampDelay(delay) {
  const n = Number(delay);
  if (!Number.isFinite(n) || n <= 0) return 100;
  return Math.min(500, Math.max(20, Math.round(n)));
}

/**
 * Fit the image into a terminal box (1 col = 1 px wide, 1 line = 2 px tall).
 * Never upscales.
 *
 * @param {number} width
 * @param {number} height
 * @param {number} [maxCols]
 * @param {number} [maxLines]
 * @returns {{ width: number, height: number }}
 */
export function fitSize(width, height, maxCols = MAX_COLS, maxLines = MAX_LINES) {
  const scale = Math.min(maxCols / width, (maxLines * 2) / height, 1);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Area-average downsample RGBA (alpha-weighted to avoid dark fringes).
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} srcW
 * @param {number} srcH
 * @param {number} dstW
 * @param {number} dstH
 * @returns {Uint8ClampedArray}
 */
export function downsample(rgba, srcW, srcH, dstW, dstH) {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  for (let dy = 0; dy < dstH; dy++) {
    const y0 = Math.floor((dy * srcH) / dstH);
    const y1 = Math.max(y0 + 1, Math.ceil(((dy + 1) * srcH) / dstH));
    for (let dx = 0; dx < dstW; dx++) {
      const x0 = Math.floor((dx * srcW) / dstW);
      const x1 = Math.max(x0 + 1, Math.ceil(((dx + 1) * srcW) / dstW));

      let r = 0;
      let g = 0;
      let b = 0;
      let alphaSum = 0;
      let weightSum = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * srcW + x) * 4;
          const pa = rgba[i + 3];
          if (!pa) continue;
          r += rgba[i] * pa;
          g += rgba[i + 1] * pa;
          b += rgba[i + 2] * pa;
          alphaSum += pa;
          weightSum += pa;
        }
      }
      const oi = (dy * dstW + dx) * 4;
      if (weightSum) {
        out[oi] = r / weightSum;
        out[oi + 1] = g / weightSum;
        out[oi + 2] = b / weightSum;
      }
      const count = (y1 - y0) * (x1 - x0);
      out[oi + 3] = count ? Math.round(alphaSum / count) : 0;
    }
  }
  return out;
}

/**
 * Light unsharp mask on opaque pixels. Downscaling a 90x102 GIF onto a small
 * terminal grid softens edges; this restores definition and contrast.
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @param {number} [amount]
 * @returns {Uint8ClampedArray}
 */
export function sharpen(rgba, width, height, amount = SHARPEN_AMOUNT) {
  const out = new Uint8ClampedArray(rgba);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (rgba[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const j = (ny * width + nx) * 4;
            if (rgba[j + 3] === 0) continue;
            sum += rgba[j + c];
            count++;
          }
        }
        if (!count) continue;
        const blurred = sum / count;
        const value = rgba[i + c] + amount * (rgba[i + c] - blurred);
        out[i + c] = value < 0 ? 0 : value > 255 ? 255 : value;
      }
    }
  }
  return out;
}

/**
 * Convert RGBA pixels into half-block ANSI lines ("▀" = top pixel fg, bottom bg).
 * Transparent pixels emit spaces with default background.
 * Uses 24-bit color by default; pass `{ truecolor: false }` to emit xterm-256 codes.
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @param {{ truecolor?: boolean }} [options]
 * @returns {string[]}
 */
export function toAnsiLines(rgba, width, height, options = {}) {
  const truecolor = options.truecolor !== false;
  const fgCode = (px) =>
    truecolor
      ? `\x1b[38;2;${px[0]};${px[1]};${px[2]}m`
      : `\x1b[38;5;${rgbToAnsi256(px[0], px[1], px[2])}m`;
  const bgCode = (px) =>
    truecolor
      ? `\x1b[48;2;${px[0]};${px[1]};${px[2]}m`
      : `\x1b[48;5;${rgbToAnsi256(px[0], px[1], px[2])}m`;

  const rows = Math.ceil(height / 2);
  const lines = [];
  for (let row = 0; row < rows; row++) {
    let out = "";
    let fg = null;
    let bg = null;
    for (let x = 0; x < width; x++) {
      const top = opaquePixel(rgba, width, height, x, row * 2);
      const bottom = opaquePixel(rgba, width, height, x, row * 2 + 1);

      if (!top && !bottom) {
        if (fg !== null || bg !== null) {
          out += RESET;
          fg = null;
          bg = null;
        }
        out += " ";
        continue;
      }

      const chosen = top ?? bottom;
      const f = fgCode(chosen);
      if (f !== fg) {
        out += f;
        fg = f;
      }
      if (top && bottom) {
        const b = bgCode(bottom);
        if (b !== bg) {
          out += b;
          bg = b;
        }
        out += "▀";
      } else {
        if (bg !== null) {
          out += BG_DEFAULT;
          bg = null;
        }
        out += top ? "▀" : "▄";
      }
    }
    if (fg !== null || bg !== null) out += RESET;
    lines.push(out);
  }
  return lines;
}

function opaquePixel(rgba, width, height, x, y) {
  if (y >= height) return null;
  const i = (y * width + x) * 4;
  if (rgba[i + 3] < ALPHA_CUTOFF) return null;
  return [rgba[i], rgba[i + 1], rgba[i + 2]];
}

/**
 * Play pre-rendered ANSI frames in place. Hides the cursor while playing and
 * always restores it. The final frame stays on screen with the cursor on the
 * line below.
 *
 * @param {{ write: (s: string) => unknown }} stream
 * @param {string[][]} frameLines
 * @param {number[]} delays
 * @param {{ maxDurationMs?: number, sleep?: (ms: number) => Promise<void> }} [options]
 */
export async function playFrames(stream, frameLines, delays, options = {}) {
  if (!Array.isArray(frameLines) || frameLines.length === 0) return;
  const sleep = options.sleep ?? defaultSleep;
  const cap = Math.min(MAX_DURATION_MS * 2, Math.max(0, options.maxDurationMs ?? MAX_DURATION_MS));
  const loopDuration = Math.max(1, delays.reduce((sum, d) => sum + d, 0));
  const loops = Math.min(50, Math.max(1, Math.floor(cap / loopDuration)));

  let restored = false;
  const restoreCursor = () => {
    if (restored) return;
    restored = true;
    try {
      stream.write(SHOW_CURSOR);
    } catch {
      // ignore
    }
  };
  process.once("exit", restoreCursor);

  try {
    stream.write(HIDE_CURSOR);
    let drawnOnce = false;
    for (let loop = 0; loop < loops; loop++) {
      for (let i = 0; i < frameLines.length; i++) {
        const lines = frameLines[i];
        if (!Array.isArray(lines) || lines.length === 0) continue;
        if (drawnOnce) stream.write(`\x1b[${lines.length}A`);
        stream.write(lines.map((line) => `\r${line}${RESET}\x1b[K\n`).join(""));
        drawnOnce = true;
        await sleep(delays[i] ?? 100);
      }
    }
  } finally {
    restoreCursor();
    process.removeListener("exit", restoreCursor);
  }
}

function halfBlockForced(env) {
  const forced = String(env?.BUGLOL_PROTOCOL ?? "").trim().toLowerCase();
  return ["half", "halfblock", "none", "off", "0"].includes(forced);
}

function tryViewerFallback(gifPath, env, options) {
  if (detectImageProtocol(env) !== null) return false;
  if (halfBlockForced(env)) return false;
  return openInViewer(gifPath, {
    env,
    config: options.config,
    spawnImpl: options.spawnImpl,
  });
}

function displaySize(gif, stream, options) {
  const termCols = Number.isInteger(stream.columns) ? stream.columns : 80;
  const termRows = Number.isInteger(stream.rows) ? stream.rows : 24;
  // Leave room for the status header, caption, and the shell prompt after the frame.
  const maxCols = Math.min(options.maxCols ?? MAX_COLS, Math.max(8, termCols - 2));
  const maxLines = Math.min(options.maxLines ?? MAX_LINES, Math.max(4, termRows - 4));
  return fitSize(gif.width, gif.height, maxCols, maxLines);
}

/**
 * Render one animated GIF to the terminal. Never throws.
 *
 * @param {string} gifPath
 * @param {{
 *   stream?: NodeJS.WriteStream,
 *   maxCols?: number,
 *   maxLines?: number,
 *   maxDurationMs?: number,
 *   sleep?: (ms: number) => Promise<void>,
 *   config?: import("./config.js").Config,
 *   spawnImpl?: typeof import("node:child_process").spawn,
 * }} [options]
 * @returns {Promise<void>}
 */
export async function renderGif(gifPath, options = {}) {
  try {
    const stream = options.stream ?? process.stdout;
    if (!stream || typeof stream.write !== "function") return;
    if (stream.isTTY === false) return;

    const env = options.env ?? process.env;
    const protocol = detectImageProtocol(env);
    const raw = readFileSync(gifPath);
    if (!protocol && tryViewerFallback(gifPath, env, options)) return;

    if (protocol === "iterm") {
      if (raw.length < 10) return;
      const width = raw.readUInt16LE(6);
      const height = raw.readUInt16LE(8);
      if (!width || !height) return;
      const box = nativeBox(width, height, stream, {
        maxCols: options.maxCols,
        maxRows: options.maxRows ?? options.maxLines,
      });
      stream.write(itermSequence(raw, box));
      return;
    }

    const gif = decodeGif(raw);
    if (gif.frames.length === 0) return;

    if (protocol === "kitty") {
      const box = nativeBox(gif.width, gif.height, stream, {
        maxCols: options.maxCols,
        maxRows: options.maxRows ?? options.maxLines,
      });
      stream.write(
        kittyAnimatedSequence(gif.frames, gif.width, gif.height, {
          rows: box.rows,
          maxDurationMs: options.maxDurationMs,
        }),
      );
      return;
    }

    if (protocol === "xterm") {
      const box = nativeBox(gif.width, gif.height, stream, {
        maxCols: options.maxCols,
        maxRows: options.maxRows ?? options.maxLines,
      });
      const sleep = options.sleep ?? defaultSleep;
      const id = xtermImageId();
      const loopDuration = Math.max(
        1,
        gif.frames.reduce((sum, frame) => sum + frame.delay, 0),
      );
      const cap = Math.min(MAX_DURATION_MS * 2, Math.max(0, options.maxDurationMs ?? MAX_DURATION_MS));
      const loops = Math.min(50, Math.max(1, Math.floor(cap / loopDuration)));
      for (let loop = 0; loop < loops; loop++) {
        for (const frame of gif.frames) {
          stream.write(xtermFrameSequence(frame.rgba, gif.width, gif.height, box.cols, box.rows, id));
          await sleep(frame.delay);
        }
      }
      stream.write(cursorBelow(box.rows));
      return;
    }

    const size = displaySize(gif, stream, options);
    const truecolor = detectColorMode(env) === "truecolor";
    const frameLines = gif.frames.map((frame) => {
      const pixels = sharpen(
        downsample(frame.rgba, gif.width, gif.height, size.width, size.height),
        size.width,
        size.height,
      );
      return toAnsiLines(pixels, size.width, size.height, { truecolor });
    });
    const delays = gif.frames.map((frame) => frame.delay);

    await playFrames(stream, frameLines, delays, options);
  } catch {
    // Rendering must never break the user's process.
  }
}

/**
 * Synchronous static (first-frame) render for exit-time hooks, where timers
 * cannot run. Returns ANSI text (ending with a newline) or "" when skipped.
 * Never throws.
 *
 * @param {string} gifPath
 * @param {{
 *   stream?: NodeJS.WriteStream,
 *   maxCols?: number,
 *   maxLines?: number,
 *   env?: NodeJS.ProcessEnv,
 *   config?: import("./config.js").Config,
 *   spawnImpl?: typeof import("node:child_process").spawn,
 * }} [options]
 * @returns {string}
 */
export function renderGifStatic(gifPath, options = {}) {
  try {
    const stream = options.stream ?? process.stdout;
    if (!stream || stream.isTTY === false) return "";
    const env = options.env ?? process.env;
    const protocol = detectImageProtocol(env);
    const raw = readFileSync(gifPath);
    if (!protocol && tryViewerFallback(gifPath, env, options)) return "\n";

    if (protocol === "iterm") {
      if (raw.length < 10) return "";
      const width = raw.readUInt16LE(6);
      const height = raw.readUInt16LE(8);
      if (!width || !height) return "";
      const box = nativeBox(width, height, stream, {
        maxCols: options.maxCols,
        maxRows: options.maxRows ?? options.maxLines,
      });
      return itermSequence(raw, box);
    }

    const gif = decodeGif(raw);
    if (gif.frames.length === 0) return "";

    if (protocol === "kitty") {
      const box = nativeBox(gif.width, gif.height, stream, {
        maxCols: options.maxCols,
        maxRows: options.maxRows ?? options.maxLines,
      });
      return kittyStaticSequence(gif.frames[0].rgba, gif.width, gif.height, { rows: box.rows });
    }

    if (protocol === "xterm") {
      const box = nativeBox(gif.width, gif.height, stream, {
        maxCols: options.maxCols,
        maxRows: options.maxRows ?? options.maxLines,
      });
      return (
        xtermFrameSequence(gif.frames[0].rgba, gif.width, gif.height, box.cols, box.rows, xtermImageId()) +
        cursorBelow(box.rows)
      );
    }

    const size = displaySize(gif, stream, options);
    const truecolor = detectColorMode(env) === "truecolor";
    const first = gif.frames[0];
    const pixels = sharpen(
      downsample(first.rgba, gif.width, gif.height, size.width, size.height),
      size.width,
      size.height,
    );
    const lines = toAnsiLines(pixels, size.width, size.height, { truecolor });
    return lines.map((line) => `${line}\x1b[K`).join("\n") + "\n";
  } catch {
    return "";
  }
}
