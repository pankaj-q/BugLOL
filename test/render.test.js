import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  decodeGif,
  detectColorMode,
  downsample,
  fitSize,
  playFrames,
  renderGif,
  rgbToAnsi256,
  sharpen,
  toAnsiLines,
} from "../src/render.js";

function memoryStream(extra = {}) {
  const chunks = [];
  return {
    chunks,
    isTTY: true,
    columns: 80,
    rows: 24,
    write(s) {
      chunks.push(s);
      return true;
    },
    ...extra,
  };
}

test("decodeGif decodes the bundled success.gif with transparent pixels", () => {
  const gif = decodeGif(readFileSync(new URL("../assets/success.gif", import.meta.url)));
  assert.equal(gif.width, 90);
  assert.equal(gif.height, 102);
  assert.ok(gif.frames.length >= 1);
  for (const frame of gif.frames) {
    assert.equal(frame.rgba.length, gif.width * gif.height * 4);
    assert.ok(frame.delay >= 20 && frame.delay <= 500);
  }
  // transparent background exists in the first frame (top-left corner)
  assert.equal(gif.frames[0].rgba[3], 0);
});

test("fitSize respects box, aspect ratio, and never upscales", () => {
  const s = fitSize(90, 102, 40, 16);
  assert.ok(s.width <= 40);
  assert.ok(s.height <= 32);
  assert.equal(s.height, 32);
  assert.deepEqual(fitSize(20, 10, 40, 16), { width: 20, height: 10 });
});

test("downsample keeps opaque color and transparency", () => {
  const src = new Uint8ClampedArray([
    255, 0, 0, 255, 255, 0, 0, 255,
    255, 0, 0, 255, 255, 0, 0, 255,
  ]);
  const out = downsample(src, 2, 2, 1, 1);
  assert.deepEqual(Array.from(out), [255, 0, 0, 255]);

  const clear = new Uint8ClampedArray(2 * 2 * 4);
  const hidden = downsample(clear, 2, 2, 1, 1);
  assert.deepEqual(Array.from(hidden), [0, 0, 0, 0]);
});

test("toAnsiLines: fully transparent -> spaces only", () => {
  const lines = toAnsiLines(new Uint8ClampedArray(4 * 2 * 4), 4, 2);
  assert.deepEqual(lines, ["    "]);
});

test("toAnsiLines: top+bottom draws half-block with fg and bg", () => {
  const rgba = new Uint8ClampedArray([
    // top row: red pixel, bottom row: blue pixel
    255, 0, 0, 255, 0, 0, 255, 255,
  ]);
  const lines = toAnsiLines(rgba, 1, 2);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /\x1b\[38;2;255;0;0m/);
  assert.match(lines[0], /\x1b\[48;2;0;0;255m/);
  assert.ok(lines[0].includes("▀"));
  assert.ok(lines[0].endsWith("\x1b[0m"));
});

test("detectColorMode picks truecolor only for capable terminals", () => {
  assert.equal(detectColorMode({ COLORTERM: "truecolor" }), "truecolor");
  assert.equal(detectColorMode({ COLORTERM: "24bit" }), "truecolor");
  assert.equal(detectColorMode({ TERM: "xterm-kitty" }), "truecolor");
  assert.equal(detectColorMode({ TERM_PROGRAM: "iTerm.app" }), "truecolor");
  assert.equal(detectColorMode({ TERM_PROGRAM: "vscode" }), "truecolor");
  assert.equal(detectColorMode({ TERM_PROGRAM: "Windows_Terminal" }), "truecolor");
  assert.equal(detectColorMode({ WT_SESSION: "abc" }), "truecolor");
  assert.equal(detectColorMode({ VTE_VERSION: "7000" }), "truecolor");
  assert.equal(detectColorMode({ VTE_VERSION: "3000" }), "256");
  assert.equal(detectColorMode({ TERM: "xterm-256color", TERM_PROGRAM: "Apple_Terminal" }), "256");
  assert.equal(detectColorMode({ TERM: "xterm-256color" }), "256");
  assert.equal(detectColorMode({}), "256");
});

test("sharpen restores edge contrast without changing alpha", () => {
  const size = 5;
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    rgba[i * 4] = 100;
    rgba[i * 4 + 1] = 100;
    rgba[i * 4 + 2] = 100;
    rgba[i * 4 + 3] = 255;
  }
  const center = (2 * size + 2) * 4;
  rgba[center] = 150;
  rgba[center + 1] = 150;
  rgba[center + 2] = 150;

  const out = sharpen(rgba, size, size, 1);
  assert.ok(out[center] > 150, `center should get sharper (${out[center]})`);
  assert.equal(out[center + 3], 255);
  assert.equal(out[0], 100); // far flat area stays flat
  assert.equal(out[3], 255);

  const transparent = new Uint8ClampedArray(4 * 2 * 4);
  assert.deepEqual(Array.from(sharpen(transparent, 4, 2)), Array.from(transparent));
});

test("rgbToAnsi256 maps to color cube and grayscale ramp", () => {
  assert.equal(rgbToAnsi256(255, 0, 0), 196);
  assert.equal(rgbToAnsi256(0, 0, 255), 21);
  assert.equal(rgbToAnsi256(0, 0, 0), 16);
  assert.equal(rgbToAnsi256(255, 255, 255), 231);
  assert.equal(rgbToAnsi256(128, 128, 128), 244);
});

test("toAnsiLines: 256-color fallback emits 38;5 / 48;5 codes", () => {
  const rgba = new Uint8ClampedArray([
    255, 0, 0, 255, 0, 0, 255, 255,
  ]);
  const lines = toAnsiLines(rgba, 1, 2, { truecolor: false });
  assert.match(lines[0], /\x1b\[38;5;196m/);
  assert.match(lines[0], /\x1b\[48;5;21m/);
  assert.ok(!lines[0].includes("38;2;"));
});

test("toAnsiLines: only bottom pixel -> lower half block, default bg", () => {
  const rgba = new Uint8ClampedArray([
    0, 0, 0, 0, 0, 255, 0, 255,
  ]);
  const lines = toAnsiLines(rgba, 1, 2);
  assert.equal(lines[0], "\x1b[38;2;0;255;0m▄\x1b[0m");
});

test("playFrames loops within cap, hides and restores cursor", async () => {
  const stream = memoryStream();
  const frameLines = [["aa", "bb"], ["cc", "dd"]];
  const delays = [100, 100];
  await playFrames(stream, frameLines, delays, { maxDurationMs: 450, sleep: async () => {} });
  const output = stream.chunks.join("");
  assert.ok(output.startsWith("\x1b[?25l"));
  assert.ok(output.endsWith("\x1b[?25h"));
  // 450 / 200 -> 2 loops -> 4 frames drawn, 3 cursor-up moves
  const moves = output.match(/\x1b\[2A/g) ?? [];
  assert.equal(moves.length, 3);
  assert.equal((output.match(/\rcc\x1b\[0m\x1b\[K\n/g) ?? []).length, 2);
});

test("playFrames restores cursor even if writing fails mid-way", async () => {
  let shown = false;
  const stream = {
    write(s) {
      if (s.startsWith("\r")) throw new Error("stream dead");
      if (s === "\x1b[?25h") shown = true;
    },
  };
  await assert.rejects(() => playFrames(stream, [["x"]], [100], { sleep: async () => {} }));
  assert.equal(shown, true);
});

test("renderGif skips non-TTY streams", async () => {
  const stream = memoryStream({ isTTY: false });
  await renderGif(new URL("../assets/success.gif", import.meta.url).pathname, {
    stream,
    env: { BUGLOL_PROTOCOL: "half" },
  });
  assert.equal(stream.chunks.length, 0);
});

test("renderGif never throws on missing files", async () => {
  const stream = memoryStream();
  await assert.doesNotReject(() =>
    renderGif("/no/such/file.gif", { stream, env: { BUGLOL_PROTOCOL: "half" } }),
  );
  assert.equal(stream.chunks.length, 0);
});

test("renderGif uses more terminal rows when available (larger GIF)", async () => {
  const small = memoryStream({ rows: 24, columns: 80 });
  const tall = memoryStream({ rows: 50, columns: 100 });
  const options = { maxDurationMs: 10, sleep: async () => {}, env: { BUGLOL_PROTOCOL: "half" } };
  await renderGif(new URL("../assets/success.gif", import.meta.url).pathname, { ...options, stream: small });
  await renderGif(new URL("../assets/success.gif", import.meta.url).pathname, { ...options, stream: tall });
  const heightOf = (stream) => stream.chunks.join("").split("\x1b[K\n").length;
  // Each loop draws N rows; tall terminal draws a bigger frame than the 24-row one.
  const smallRows = heightOf(small) / 2;
  const tallRows = heightOf(tall) / 2;
  assert.ok(tallRows > smallRows, `tall (${tallRows}) should exceed small (${smallRows})`);
});

test("renderGif draws frames to a TTY stream", async () => {
  const stream = memoryStream();
  await renderGif(new URL("../assets/port.gif", import.meta.url).pathname, {
    stream,
    maxDurationMs: 10,
    sleep: async () => {},
    env: { BUGLOL_PROTOCOL: "half" },
  });
  const output = stream.chunks.join("");
  assert.ok(output.includes("\x1b[?25l"));
  assert.ok(output.includes("\x1b[?25h"));
  assert.ok(output.includes("▀") || output.includes("▄"));
});
