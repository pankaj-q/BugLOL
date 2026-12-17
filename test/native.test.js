import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

import {
  detectImageProtocol,
  encodePng,
  itermSequence,
  kittyAnimatedSequence,
  kittyStaticSequence,
  kittyTransmit,
  nativeBox,
  vscodeImagesEnabled,
} from "../src/native.js";
import { renderGif, renderGifStatic } from "../src/render.js";

const SUCCESS_PATH = new URL("../assets/success.gif", import.meta.url).pathname;

function memoryStream(extra = {}) {
  const chunks = [];
  return {
    chunks,
    isTTY: true,
    columns: 100,
    rows: 40,
    write(s) {
      chunks.push(s);
      return true;
    },
    ...extra,
  };
}

test("detectImageProtocol recognizes iTerm2, WezTerm, kitty, Ghostty", () => {
  assert.equal(detectImageProtocol({ TERM_PROGRAM: "iTerm.app" }), "iterm");
  assert.equal(detectImageProtocol({ ITERM_SESSION_ID: "w0t0p0" }), "iterm");
  assert.equal(detectImageProtocol({ TERM_PROGRAM: "WezTerm" }), "iterm");
  assert.equal(detectImageProtocol({ WEZTERM_PANE: "0" }), "iterm");
  assert.equal(detectImageProtocol({ TERM: "xterm-kitty" }), "kitty");
  assert.equal(detectImageProtocol({ KITTY_WINDOW_ID: "1" }), "kitty");
  assert.equal(detectImageProtocol({ TERM: "xterm-ghostty" }), "kitty");
  assert.equal(detectImageProtocol({ TERM_PROGRAM: "ghostty" }), "kitty");
});

test("detectImageProtocol falls back to half-blocks elsewhere and in tmux", () => {
  assert.equal(detectImageProtocol({ TERM_PROGRAM: "Apple_Terminal", TERM: "xterm-256color" }), null);
  assert.equal(detectImageProtocol({}), null);
  assert.equal(detectImageProtocol({ TERM: "xterm-kitty", TMUX: "/tmp/tmux-0/default,1,0" }), null);
  assert.equal(detectImageProtocol({ TERM_PROGRAM: "iTerm.app", STY: "123.pts" }), null);
});

test("vscodeImagesEnabled reads workspace settings and respects gpuAcceleration", () => {
  const dir = mkdtempSync(join(tmpdir(), "buglol-vscode-"));
  mkdirSync(join(dir, ".vscode"));
  writeFileSync(join(dir, ".vscode", "settings.json"), '{ "terminal.integrated.enableImages": true }');
  assert.equal(vscodeImagesEnabled({}, dir), true);

  writeFileSync(
    join(dir, ".vscode", "settings.json"),
    '{\n // comment\n "terminal.integrated.enableImages": true,\n "terminal.integrated.gpuAcceleration": "off",\n}',
  );
  assert.equal(vscodeImagesEnabled({}, dir), false);

  writeFileSync(join(dir, ".vscode", "settings.json"), '{ "terminal.integrated.enableImages": false }');
  assert.equal(vscodeImagesEnabled({}, dir), false);
});

test("BUGLOL_PROTOCOL overrides detection", () => {
  assert.equal(detectImageProtocol({ BUGLOL_PROTOCOL: "iterm" }), "iterm");
  assert.equal(detectImageProtocol({ BUGLOL_PROTOCOL: "kitty" }), "kitty");
  assert.equal(detectImageProtocol({ BUGLOL_PROTOCOL: "xterm" }), "xterm");
  assert.equal(detectImageProtocol({ BUGLOL_PROTOCOL: "half", TERM_PROGRAM: "iTerm.app" }), null);
  assert.equal(detectImageProtocol({ BUGLOL_PROTOCOL: "none", TERM: "xterm-kitty" }), null);
});

test("nativeBox fits terminal and preserves rough aspect ratio", () => {
  const box = nativeBox(90, 102, { columns: 100, rows: 40 });
  assert.ok(box.cols <= 60);
  assert.ok(box.rows <= 26);
  assert.ok(box.rows > box.cols * 0.4 && box.rows < box.cols * 0.8);

  const small = nativeBox(90, 102, { columns: 80, rows: 24 });
  assert.ok(small.rows <= 18);
  assert.ok(small.cols >= 4);
});

test("encodePng produces a valid RGBA PNG", () => {
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 128]);
  const png = encodePng(rgba, 2, 1);
  assert.deepEqual(Array.from(png.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 2); // width
  assert.equal(png.readUInt32BE(20), 1); // height
  assert.equal(png[24], 8); // bit depth
  assert.equal(png[25], 6); // RGBA
  // IDAT payload inflates to filter byte + raw RGBA rows
  const idatLen = png.readUInt32BE(33);
  assert.equal(png.toString("ascii", 37, 41), "IDAT");
  const raw = inflateSync(png.subarray(41, 41 + idatLen));
  assert.deepEqual(Array.from(raw), [0, 255, 0, 0, 255, 0, 255, 0, 128]);
});

test("itermSequence embeds the original GIF as base64 with cell size", () => {
  const bytes = readFileSync(SUCCESS_PATH);
  const seq = itermSequence(bytes, { cols: 45, rows: 26 });
  assert.ok(seq.startsWith("\x1b]1337;File=inline=1;preserveAspectRatio=1;width=45;height=26:"));
  assert.ok(seq.endsWith("\x07\n"));
  const payload = seq.slice(seq.indexOf(":") + 1, -2);
  assert.deepEqual(Buffer.from(payload, "base64"), bytes);
});

test("kittyTransmit chunks payloads at 4096 base64 chars with m flags", () => {
  const payload = "A".repeat(4096 * 2 + 10);
  const seq = kittyTransmit("a=T,f=100,i=1,q=2", payload);
  const chunks = [...seq.matchAll(/\x1b_G([^;]*);([^\x1b]*)\x1b\\/g)];
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0][1], "a=T,f=100,i=1,q=2,m=1");
  assert.equal(chunks[1][1], "m=1");
  assert.equal(chunks[2][1], "m=0");
  assert.equal(chunks.map((c) => c[2]).join(""), payload);
  assert.ok(chunks.every((c) => c[2].length <= 4096));
});

test("kittyAnimatedSequence adds frames, gaps, loops, and moves cursor down", () => {
  const pixel = new Uint8ClampedArray([255, 0, 0, 255]);
  const frames = [
    { rgba: pixel, delay: 100 },
    { rgba: new Uint8ClampedArray([0, 0, 255, 255]), delay: 200 },
  ];
  const seq = kittyAnimatedSequence(frames, 1, 1, { rows: 3, maxDurationMs: 1000 });
  assert.match(seq, /\x1b_Ga=T,f=100,i=\d+,q=2,s=1,v=1,m=0;/);
  assert.match(seq, /\x1b_Ga=f,f=100,i=\d+,q=2,m=0;/);
  assert.match(seq, /a=a,i=\d+,q=2,s=3,r=1,z=100/);
  assert.match(seq, /a=a,i=\d+,q=2,s=3,r=2,z=200/);
  assert.match(seq, /a=a,i=\d+,q=2,s=4,v=3/);
  assert.match(seq, /a=a,i=\d+,q=2,s=2\x1b\\/);
  assert.ok(seq.endsWith("\r\n\n\n"));
});

test("kittyStaticSequence transmits one PNG and moves cursor down", () => {
  const seq = kittyStaticSequence(new Uint8ClampedArray([0, 255, 0, 255]), 1, 1, { rows: 2 });
  assert.match(seq, /^\x1b_Ga=T,f=100,i=\d+,q=2,s=1,v=1,m=0;/);
  assert.ok(seq.endsWith("\r\n\n"));
});

test("renderGif uses iTerm2 protocol when available (no half-blocks)", async () => {
  const stream = memoryStream();
  await renderGif(SUCCESS_PATH, { stream, env: { TERM_PROGRAM: "iTerm.app" } });
  const output = stream.chunks.join("");
  assert.ok(output.startsWith("\x1b]1337;File=inline=1;"));
  assert.ok(!output.includes("▀") && !output.includes("▄"));
});

test("renderGif uses kitty graphics protocol when available (no half-blocks)", async () => {
  const stream = memoryStream();
  await renderGif(SUCCESS_PATH, { stream, env: { TERM: "xterm-kitty" }, maxDurationMs: 10 });
  const output = stream.chunks.join("");
  assert.ok(output.includes("\x1b_Ga=T,f=100,"));
  assert.ok(!output.includes("▀") && !output.includes("▄"));
  assert.ok(output.endsWith("\n"));
});

test("renderGifStatic uses native protocols synchronously", () => {
  const iterm = renderGifStatic(SUCCESS_PATH, { stream: memoryStream(), env: { TERM_PROGRAM: "iTerm.app" } });
  assert.ok(iterm.startsWith("\x1b]1337;File=inline=1;"));

  const kitty = renderGifStatic(SUCCESS_PATH, { stream: memoryStream(), env: { TERM: "xterm-kitty" } });
  assert.ok(kitty.startsWith("\x1b_Ga=T,f=100,"));
});

test("react uses native inline image and still prints colored header/caption", async () => {
  const { react } = await import("../src/index.js");
  const { DEFAULT_CONFIG } = await import("../src/config.js");
  const stream = memoryStream();
  await react("error", {
    stream,
    env: { TERM_PROGRAM: "WezTerm" },
    config: DEFAULT_CONFIG,
  });
  const out = stream.chunks.join("");
  assert.match(out, /\x1b\[1;91m● ERROR\x1b\[0m/);
  assert.ok(out.includes("\x1b]1337;File=inline=1;"));
  assert.ok(out.includes("\x1b[1;91m🐛 well well well , Me hu bug !\x1b[0m"));
  assert.ok(!out.includes("▀"));
});

test("renderGif sends animated frames for xterm.js image terminals", async () => {
  const stream = memoryStream();
  await renderGif(SUCCESS_PATH, {
    stream,
    env: { BUGLOL_PROTOCOL: "xterm" },
    maxDurationMs: 10,
    sleep: async () => {},
  });
  const output = stream.chunks.join("");
  assert.ok(output.includes("a=T,f=100,"));
  assert.match(output, /c=\d+,r=\d+,C=1/);
  assert.ok(output.endsWith("\n"));
  assert.ok(!output.includes("▀") && !output.includes("▄"));
  // 17 source frames, sent once per loop
  assert.ok((output.match(/a=T,f=100,/g) ?? []).length >= 17);
});

test("renderGifStatic sends one frame for xterm.js image terminals", () => {
  const out = renderGifStatic(SUCCESS_PATH, {
    stream: memoryStream(),
    env: { BUGLOL_PROTOCOL: "xterm" },
  });
  assert.match(out, /^\x1b_Ga=T,f=100,i=\d+,q=2,c=\d+,r=\d+,C=1,m=[01];/);
  assert.ok(out.endsWith("\n"));
});

test("renderGif still uses half-blocks in VS Code terminal when images are disabled", async () => {
  const stream = memoryStream();
  await renderGif(SUCCESS_PATH, {
    stream,
    env: { TERM_PROGRAM: "vscode", TERM: "xterm-256color", BUGLOL_PROTOCOL: "half" },
    maxDurationMs: 10,
    sleep: async () => {},
  });
  const output = stream.chunks.join("");
  assert.ok(output.includes("▀") || output.includes("▄"));
  assert.ok(!output.includes("1337;File"));
});
