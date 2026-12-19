// Native inline-image protocols for terminals that can render the real GIFs
// at full resolution instead of half-block ANSI art:
// - iTerm2 protocol (OSC 1337 File=inline=1) for iTerm2 and WezTerm
// - kitty graphics protocol (with animation) for kitty and Ghostty
//
// Everything here is pure string/byte building: no extra dependencies.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const OSC = "\x1b]";
const ST = "\x1b\\";
const APC = "\x1b_G";

/** Minimal JSONC parser for VS Code / Cursor settings.json files. */
export function parseJsonc(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (inString) {
      out += c;
      if (c === "\\") {
        out += next ?? "";
        i++;
      } else if (c === '"') {
        inString = false;
      }
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 1;
    } else {
      out += c;
    }
  }
  try {
    return JSON.parse(out.replace(/,\s*([}\]])/g, "$1"));
  } catch {
    return null;
  }
}

function readJsonc(file) {
  try {
    return parseJsonc(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function appSettingsFiles(env = process.env) {
  const home = env?.HOME || env?.USERPROFILE || homedir();
  const apps = ["Cursor", "Code", "Windsurf"];
  if (process.platform === "darwin") {
    return apps.map((app) => join(home, "Library", "Application Support", app, "User", "settings.json"));
  }
  if (process.platform === "win32") {
    const appData = env.APPDATA || join(home, "AppData", "Roaming");
    return apps.map((app) => join(appData, app, "User", "settings.json"));
  }
  return apps.map((app) => join(home, ".config", app, "User", "settings.json"));
}

/**
 * True when the VS Code / Cursor terminal has image support enabled
 * (`terminal.integrated.enableImages: true`, GPU acceleration not off).
 * Reads the editor's settings files; never throws.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string} [cwd]
 * @returns {boolean}
 */
export function vscodeImagesEnabled(env = process.env, cwd = process.cwd()) {
  let enabled = false;
  let gpuOff = false;

  for (const file of appSettingsFiles(env)) {
    const data = readJsonc(file);
    if (!data) continue;
    if (data["terminal.integrated.enableImages"] === true) enabled = true;
    if (data["terminal.integrated.gpuAcceleration"] === "off") gpuOff = true;
  }
  for (const file of [join(cwd, ".vscode", "settings.json"), join(cwd, ".cursor", "settings.json")]) {
    const data = readJsonc(file);
    if (!data) continue;
    if (typeof data["terminal.integrated.enableImages"] === "boolean") {
      enabled = data["terminal.integrated.enableImages"];
    }
    if (typeof data["terminal.integrated.gpuAcceleration"] === "string") {
      gpuOff = data["terminal.integrated.gpuAcceleration"] === "off";
    }
  }
  return enabled && !gpuOff;
}

/**
 * Pick the best inline-image protocol for the current terminal, or null when
 * the half-block renderer should be used.
 *
 * Override with `BUGLOL_PROTOCOL=iterm|kitty|half`.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {"iterm" | "kitty" | null}
 */
export function detectImageProtocol(env = process.env) {
  const forced = String(env.BUGLOL_PROTOCOL ?? "").trim().toLowerCase();
  if (["half", "halfblock", "none", "off", "0"].includes(forced)) return null;
  if (["iterm", "iterm2"].includes(forced)) return "iterm";
  if (["kitty", "ghostty"].includes(forced)) return "kitty";
  if (["xterm", "vscode", "cursor"].includes(forced)) return "xterm";

  // Inside tmux/screen, raw graphics escapes need passthrough wrapping; fall
  // back to half-blocks rather than print broken sequences.
  if (env.TMUX || env.STY) return null;

  const term = String(env.TERM ?? "").toLowerCase();
  const program = String(env.TERM_PROGRAM ?? "").toLowerCase();

  // VS Code / Cursor terminals support inline images only when explicitly
  // enabled in settings; otherwise stick to half-blocks.
  if (program === "vscode") {
    return vscodeImagesEnabled(env) ? "xterm" : null;
  }

  if (
    env.KITTY_WINDOW_ID ||
    term.includes("kitty") ||
    term.includes("ghostty") ||
    program === "ghostty"
  ) {
    return "kitty";
  }
  if (
    env.ITERM_SESSION_ID ||
    program === "iterm.app" ||
    program === "wezterm" ||
    env.WEZTERM_PANE ||
    env.WEZTERM_EXECUTABLE
  ) {
    return "iterm";
  }
  return null;
}

/**
 * Cell grid (cols x rows) to display an image in, preserving its aspect ratio.
 * Assumes a typical terminal cell that is roughly twice as tall as it is wide.
 *
 * @param {number} width  image pixel width
 * @param {number} height image pixel height
 * @param {{ columns?: number, rows?: number }} stream
 * @param {{ maxCols?: number, maxRows?: number }} [options]
 * @returns {{ cols: number, rows: number }}
 */
export function nativeBox(width, height, stream, options = {}) {
  const termCols = Number.isInteger(stream?.columns) ? stream.columns : 80;
  const termRows = Number.isInteger(stream?.rows) ? stream.rows : 24;
  const maxCols = Math.min(options.maxCols ?? 60, Math.max(8, termCols - 4));
  const maxRows = Math.min(options.maxRows ?? 26, Math.max(4, termRows - 6));

  let cols = maxCols;
  let rows = Math.ceil((cols * height) / (width * 2));
  if (rows > maxRows) {
    rows = maxRows;
    cols = Math.floor((rows * 2 * width) / height);
  }
  return { cols: Math.max(4, cols), rows: Math.max(2, rows) };
}

/**
 * iTerm2 inline image sequence carrying the original animated GIF.
 *
 * @param {Uint8Array | Buffer} gifBytes
 * @param {{ cols: number, rows: number }} box
 * @returns {string}
 */
export function itermSequence(gifBytes, box) {
  const payload = Buffer.from(gifBytes).toString("base64");
  return (
    `${OSC}1337;File=inline=1;preserveAspectRatio=1;width=${box.cols};height=${box.rows}:` +
    `${payload}\x07\n`
  );
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

/**
 * Encode RGBA pixels as a PNG buffer (8-bit RGBA, no interlacing).
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @returns {Buffer}
 */
export function encodePng(rgba, width, height) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  const src = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    src.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 6 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Escape into chunked kitty graphics APC sequences (payload <= 4096 chars per
 * chunk, `m=1` on all but the final chunk).
 *
 * @param {string} control control data without trailing comma
 * @param {string} base64 payload
 * @returns {string}
 */
export function kittyTransmit(control, base64) {
  const MAX = 4096;
  let out = "";
  if (base64.length === 0) {
    return `${APC}${control},m=0;${ST}`;
  }
  for (let offset = 0; offset < base64.length; offset += MAX) {
    const part = base64.slice(offset, offset + MAX);
    const more = offset + MAX < base64.length ? 1 : 0;
    const prefix = offset === 0 ? `${control},m=${more}` : `m=${more}`;
    out += `${APC}${prefix};${part}${ST}`;
  }
  return out;
}

function kittyId() {
  return 1 + ((process.pid * 2654435761) % 1000000);
}

function newlineAfterImage(rows) {
  return "\r" + "\n".repeat(rows);
}

/**
 * Kitty graphics protocol: transmit every GIF frame as a PNG image, then set
 * per-frame gaps and start a finite animation (capped so it doesn't loop
 * forever in scrollback).
 *
 * @param {Array<{ rgba: Uint8ClampedArray, delay: number }>} frames
 * @param {number} width
 * @param {number} height
 * @param {{ rows: number, maxDurationMs?: number }} options
 * @returns {string}
 */
export function kittyAnimatedSequence(frames, width, height, options) {
  if (!Array.isArray(frames) || frames.length === 0) return "";
  const id = kittyId();
  const rows = options.rows;
  let out = "";

  const firstPng = encodePng(frames[0].rgba, width, height).toString("base64");
  out += kittyTransmit(`a=T,f=100,i=${id},q=2,s=${width},v=${height}`, firstPng);

  if (frames.length > 1) {
    let loopDuration = 0;
    for (let i = 0; i < frames.length; i++) {
      const delay = Math.max(20, Number(frames[i].delay) || 100);
      loopDuration += delay;
      if (i > 0) {
        const png = encodePng(frames[i].rgba, width, height).toString("base64");
        out += kittyTransmit(`a=f,f=100,i=${id},q=2`, png);
      }
      // Frame numbers in animation control are 1-based.
      out += `${APC}a=a,i=${id},q=2,s=3,r=${i + 1},z=${delay}${ST}`;
    }
    const cap = Math.min(10000, Math.max(200, options.maxDurationMs ?? 2000));
    const loops = Math.max(1, Math.min(50, Math.floor(cap / Math.max(1, loopDuration))));
    out += `${APC}a=a,i=${id},q=2,s=4,v=${loops}${ST}`;
    out += `${APC}a=a,i=${id},q=2,s=2${ST}`;
  }

  out += newlineAfterImage(rows);
  return out;
}

/**
 * Single-frame kitty image (used by synchronous exit-time rendering).
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @param {{ rows: number }} options
 * @returns {string}
 */
export function kittyStaticSequence(rgba, width, height, options) {
  const id = kittyId();
  const png = encodePng(rgba, width, height).toString("base64");
  return (
    kittyTransmit(`a=T,f=100,i=${id},q=2,s=${width},v=${height}`, png) +
    newlineAfterImage(options.rows)
  );
}

/**
 * One frame for the xterm.js image addon used by VS Code / Cursor
 * (`terminal.integrated.enableImages`). Uses kitty transmit-display with
 * explicit cell size and `C=1` (keep cursor in place so frames replace each
 * other at the same cell).
 *
 * @param {Uint8ClampedArray} rgba
 * @param {number} width
 * @param {number} height
 * @param {number} cols
 * @param {number} rows
 * @param {number} id
 * @returns {string}
 */
export function xtermFrameSequence(rgba, width, height, cols, rows, id) {
  const png = encodePng(rgba, width, height).toString("base64");
  return kittyTransmit(`a=T,f=100,i=${id},q=2,c=${cols},r=${rows},C=1`, png);
}

/** A fresh image id for xterm frame replacement. */
export function xtermImageId() {
  return kittyId();
}

/** Move the cursor below an inline image of `rows` terminal lines. */
export function cursorBelow(rows) {
  return newlineAfterImage(rows);
}
