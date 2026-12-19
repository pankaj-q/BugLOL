import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_CONFIG } from "../src/config.js";
import { MESSAGES, assetPath, react } from "../src/index.js";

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

const fast = { sleep: async () => {}, maxDurationMs: 10 };

test("assetPath resolves bundled GIFs and rejects unknown kinds", () => {
  assert.ok(assetPath("success").endsWith("/assets/success.gif"));
  assert.ok(assetPath("error").endsWith("/assets/error.gif"));
  assert.ok(assetPath("port").endsWith("/assets/port.gif"));
  assert.equal(assetPath("nope"), null);
  assert.equal(assetPath("toString"), null);
  assert.equal(assetPath("__proto__"), null);
  assert.equal(assetPath(null), null);
});

test("react renders GIF and message for each kind on a TTY", async () => {
  const expected = {
    success: ["\x1b[1;92m", "SUCCESS", "code finished cleanly"],
    error: ["\x1b[1;91m", "ERROR", "code crashed"],
    port: ["\x1b[1;93m", "PORT BUSY", "port already in use"],
  };
  for (const kind of ["success", "error", "port"]) {
    const stream = memoryStream();
    await react(kind, { stream, env: { BUGLOL_VIEWER: "0" }, config: DEFAULT_CONFIG, ...fast });
    const out = stream.chunks.join("");
    assert.ok(out.includes("\x1b[?25l"), `${kind} hides cursor`);
    assert.ok(out.includes("\x1b[?25h"), `${kind} restores cursor`);
    assert.ok(out.includes("▀") || out.includes("▄"), `${kind} draws half-blocks`);
    assert.ok(out.includes(MESSAGES[kind]), `${kind} prints message`);
    for (const token of expected[kind]) {
      assert.ok(out.includes(token), `${kind} output includes ${token}`);
    }
    // caption is colored with the status color and reset afterwards
    assert.ok(out.includes(`${expected[kind][0]}${MESSAGES[kind]}\x1b[0m`), `${kind} colored caption`);
  }
});

test("react uses truecolor codes when the terminal supports them", async () => {
  const stream = memoryStream();
  await react("success", {
    stream,
    env: { COLORTERM: "truecolor", BUGLOL_VIEWER: "0" },
    config: DEFAULT_CONFIG,
    ...fast,
  });
  const out = stream.chunks.join("");
  assert.match(out, /\x1b\[38;2;\d+;\d+;\d+m/);
  assert.ok(!/\x1b\[38;5;/.test(out));
});

test("react is silent in CI, NO_COLOR, disabled config, and non-TTY", async () => {
  const cases = [
    { env: { CI: "true" } },
    { env: { NO_COLOR: "1" } },
    { env: { BUGLOL_DISABLED: "1" } },
    { stream: memoryStream({ isTTY: false }) },
    { config: { ...DEFAULT_CONFIG, enabled: false } },
    { config: { ...DEFAULT_CONFIG, success: false }, kind: "success" },
  ];
  for (const c of cases) {
    const stream = c.stream ?? memoryStream();
    await react(c.kind ?? "success", {
      stream,
      env: c.env ?? {},
      config: c.config ?? DEFAULT_CONFIG,
      ...fast,
    });
    assert.equal(stream.chunks.length, 0, JSON.stringify(c));
  }
});

test("react ignores unknown kinds and never throws on broken streams", async () => {
  const stream = memoryStream();
  await react("unknown", { stream, env: { BUGLOL_VIEWER: "0" }, config: DEFAULT_CONFIG, ...fast });
  assert.equal(stream.chunks.length, 0);

  const broken = {
    isTTY: true,
    columns: 80,
    rows: 24,
    write() {
      throw new Error("broken pipe");
    },
  };
  await assert.doesNotReject(() =>
    react("success", { stream: broken, env: { BUGLOL_VIEWER: "0" }, config: DEFAULT_CONFIG, ...fast }),
  );
});
