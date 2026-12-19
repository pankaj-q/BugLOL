import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DEFAULT_CONFIG } from "../src/config.js";
import { renderGif, renderGifStatic } from "../src/render.js";
import {
  canOpenViewer,
  openInViewer,
  viewerCommand,
  viewerEnabled,
} from "../src/viewer.js";

const SUCCESS_PATH = new URL("../assets/success.gif", import.meta.url).pathname;

function memoryStream(extra = {}) {
  const chunks = [];
  return {
    chunks,
    isTTY: true,
    columns: 80,
    rows: 24,
    write(s) {
      chunks.push(String(s));
      return true;
    },
    ...extra,
  };
}

function fakeSpawn() {
  const calls = [];
  const spawnImpl = (command, args, options) => {
    calls.push({ command, args, options });
    return { on() {}, unref() {} };
  };
  return { calls, spawnImpl };
}

test("viewerEnabled defaults on and respects env/config off values", () => {
  assert.equal(viewerEnabled({}), true);
  assert.equal(viewerEnabled({ BUGLOL_VIEWER: "1" }), true);
  assert.equal(viewerEnabled({ BUGLOL_VIEWER: "0" }), false);
  assert.equal(viewerEnabled({ BUGLOL_VIEWER: "false" }), false);
  assert.equal(viewerEnabled({ BUGLOL_VIEWER: "OFF" }), false);
  assert.equal(viewerEnabled({ BUGLOL_VIEWER: "1" }, { viewer: false }), false);
});

test("canOpenViewer skips SSH, CI, NO_COLOR, and headless Linux", () => {
  assert.equal(canOpenViewer({}, "darwin"), true);
  assert.equal(canOpenViewer({}, "win32"), true);
  assert.equal(canOpenViewer({ DISPLAY: ":0" }, "linux"), true);
  assert.equal(canOpenViewer({ WAYLAND_DISPLAY: "wayland-0" }, "linux"), true);
  assert.equal(canOpenViewer({}, "linux"), false);
  assert.equal(canOpenViewer({ SSH_TTY: "/dev/pts/1" }, "darwin"), false);
  assert.equal(canOpenViewer({ CI: "true" }, "darwin"), false);
  assert.equal(canOpenViewer({ NO_COLOR: "1" }, "darwin"), false);
  assert.equal(canOpenViewer({ BUGLOL_VIEWER: "0" }, "darwin"), false);
});

test("viewerCommand maps platform commands", () => {
  assert.deepEqual(viewerCommand("/tmp/a.gif", "darwin"), { command: "open", args: ["/tmp/a.gif"] });
  assert.deepEqual(viewerCommand("/tmp/a.gif", "win32"), {
    command: "cmd",
    args: ["/c", "start", "", "/tmp/a.gif"],
  });
  assert.deepEqual(viewerCommand("/tmp/a.gif", "linux"), {
    command: "xdg-open",
    args: ["/tmp/a.gif"],
  });
  assert.equal(viewerCommand("/tmp/a.gif", "sunos"), null);
});

test("openInViewer spawns detached and skips when disabled or headless", () => {
  const { calls, spawnImpl } = fakeSpawn();
  assert.equal(openInViewer("/tmp/a.gif", { env: {}, platform: "darwin", spawnImpl }), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "open");
  assert.equal(calls[0].args[0], "/tmp/a.gif");
  assert.equal(calls[0].options.detached, true);
  assert.equal(calls[0].options.stdio, "ignore");

  const skipped = fakeSpawn();
  assert.equal(
    openInViewer("/tmp/a.gif", {
      env: { BUGLOL_VIEWER: "0" },
      platform: "darwin",
      spawnImpl: skipped.spawnImpl,
    }),
    false,
  );
  assert.equal(
    openInViewer("/tmp/a.gif", {
      env: {},
      platform: "linux",
      spawnImpl: skipped.spawnImpl,
    }),
    false,
  );
  assert.equal(
    openInViewer("/tmp/a.gif", {
      env: {},
      platform: "darwin",
      config: { viewer: false },
      spawnImpl: skipped.spawnImpl,
    }),
    false,
  );
  assert.equal(skipped.calls.length, 0);
});

test("renderGif opens the original GIF in the viewer instead of blurry half-blocks", async () => {
  const { calls, spawnImpl } = fakeSpawn();
  const stream = memoryStream();
  const env = { BUGLOL_VIEWER: "1", DISPLAY: ":0" };
  await renderGif(SUCCESS_PATH, { stream, env, spawnImpl });
  assert.equal(calls.length, 1);
  const expected = viewerCommand(SUCCESS_PATH, process.platform);
  assert.equal(calls[0].command, expected.command);
  assert.ok(calls[0].args.includes(SUCCESS_PATH));
  assert.equal(stream.chunks.length, 0);
});

test("renderGif skips viewer when BUGLOL_VIEWER=0, config.viewer=false, or forced half", async () => {
  const stream = memoryStream();
  await renderGif(SUCCESS_PATH, {
    stream,
    env: { BUGLOL_VIEWER: "1", DISPLAY: ":0" },
    config: { ...DEFAULT_CONFIG, viewer: false },
    spawnImpl: fakeSpawn().spawnImpl,
    maxDurationMs: 10,
    sleep: async () => {},
  });
  assert.ok(stream.chunks.join("").includes("▀") || stream.chunks.join("").includes("▄"));

  const forced = memoryStream();
  const { calls, spawnImpl } = fakeSpawn();
  await renderGif(SUCCESS_PATH, {
    stream: forced,
    env: { BUGLOL_VIEWER: "1", DISPLAY: ":0", BUGLOL_PROTOCOL: "half" },
    spawnImpl,
    maxDurationMs: 10,
    sleep: async () => {},
  });
  assert.equal(calls.length, 0);
  assert.ok(forced.chunks.join("").includes("▀") || forced.chunks.join("").includes("▄"));
});

test("renderGif still uses native protocol without launching viewer", async () => {
  const { calls, spawnImpl } = fakeSpawn();
  const stream = memoryStream();
  await renderGif(SUCCESS_PATH, {
    stream,
    env: { BUGLOL_VIEWER: "1", TERM_PROGRAM: "WezTerm" },
    spawnImpl,
  });
  assert.equal(calls.length, 0);
  assert.ok(stream.chunks.join("").includes("1337;File"));
});

test("renderGifStatic opens viewer and returns a spacer line", () => {
  const { calls, spawnImpl } = fakeSpawn();
  const stream = memoryStream();
  const out = renderGifStatic(SUCCESS_PATH, {
    stream,
    env: { BUGLOL_VIEWER: "1", DISPLAY: ":0" },
    spawnImpl,
  });
  assert.equal(calls.length, 1);
  assert.equal(out, "\n");
});

test("viewer ignores missing gif gracefully in renderGif", async () => {
  const stream = memoryStream();
  await assert.doesNotReject(() =>
    renderGif(join(mkdtempSync(join(tmpdir(), "buglol-viewer-")), "missing.gif"), {
      stream,
      env: { BUGLOL_VIEWER: "1", DISPLAY: ":0" },
      spawnImpl: fakeSpawn().spawnImpl,
    }),
  );
  assert.equal(stream.chunks.length, 0);
});
