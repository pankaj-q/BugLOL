import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { appSettingsFiles } from "../src/native.js";

const BIN = fileURLToPath(new URL("../bin/buglol.js", import.meta.url));
const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const PTY_RUNNER = fileURLToPath(new URL("./pty_runner.py", import.meta.url));
const NODE = process.execPath;
const cleanEnv = {
  ...process.env,
  CI: "",
  NO_COLOR: "",
  BUGLOL_DISABLED: "0",
  BUGLOL_PROTOCOL: "half",
  BUGLOL_VIEWER: "0",
};

function runGifrun(args, options = {}) {
  return spawnSync(NODE, [BIN, ...args], { encoding: "utf8", ...options });
}

/** Run a command inside a pseudo-terminal so stdout isTTY is true. Output is merged. */
function runInPty(args, env = {}) {
  return spawnSync("python3", [PTY_RUNNER, ...args], {
    encoding: "utf8",
    env: { ...cleanEnv, ...env },
    timeout: 20000,
  });
}

const usesPty = process.platform !== "win32";

test("no args prints usage and exits 1", () => {
  const res = runGifrun([]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Usage: buglol/);
});

test("--help exits 0, --version prints a version", () => {
  const help = runGifrun(["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage: buglol/);

  const ver = runGifrun(["--version"]);
  assert.equal(ver.status, 0);
  assert.match(ver.stdout.trim(), /^\d+\.\d+\.\d+/);
});

test("setup enables editor inline-image settings in the selected home", () => {
  const home = mkdtempSync(join(tmpdir(), "buglol-cli-setup-"));
  const res = runGifrun(["setup"], {
    env: { ...cleanEnv, HOME: home, APPDATA: home, VSCODE_IPC_HOOK_CLI: "", CURSOR_TRACE_ID: "" },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /inline terminal images/);
  // One default editor settings file should have been created under HOME.
  const created = appSettingsFiles({ HOME: home, APPDATA: home }).filter((f) => {
    try {
      return readFileSync(f, "utf8").includes("terminal.integrated.enableImages");
    } catch {
      return false;
    }
  });
  assert.equal(created.length, 1);
});

test("passes through stdout and exit code 0", () => {
  const res = runGifrun([NODE, `${FIXTURES}ok.js`], { env: cleanEnv });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /fixture-ok/);
  // non-TTY: no animation printed
  assert.ok(!res.stdout.includes("Congratulations"));
});

test("passes through stderr and non-zero exit code on crash", () => {
  const res = runGifrun([NODE, `${FIXTURES}crash.js`], { env: cleanEnv });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /fixture-boom/);
});

test("unknown command exits 127 with an error message", () => {
  const res = runGifrun(["definitely-not-a-real-command-xyz"], { env: cleanEnv });
  assert.equal(res.status, 127);
  assert.match(res.stderr, /buglol: /);
});

test("port already in use is detected and exit code preserved", async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const res = runGifrun([NODE, `${FIXTURES}listen.js`, String(port)], { env: cleanEnv });
    assert.equal(res.status, 1);
    assert.match(res.stderr, /EADDRINUSE/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("PTY: wrapper reacts on success / crash / port busy", async (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const ok = runInPty([NODE, BIN, NODE, `${FIXTURES}ok.js`]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Congratulat/);

  const crash = runInPty([NODE, BIN, NODE, `${FIXTURES}crash.js`]);
  assert.equal(crash.status, 1);
  assert.match(crash.stdout, /Main bug hun re/);

  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const busy = runInPty([NODE, BIN, NODE, `${FIXTURES}listen.js`, String(port)]);
    assert.equal(busy.status, 1);
    assert.match(busy.stdout, /Port is busy/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("PTY: wrapper reacts success while a long-running process is still alive", (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const slow = runInPty(
    [NODE, BIN, NODE, "-e", "setTimeout(() => {}, 300)"],
    { BUGLOL_RUNNING_AFTER_MS: "80" },
  );
  assert.equal(slow.status, 0, slow.stderr);
  assert.match(slow.stdout, /Congratulat/);
  assert.equal((slow.stdout.match(/Congratulations/g) ?? []).length, 1);
});

test("PTY: nested buglol wrappers react only once", (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const res = runInPty([NODE, BIN, NODE, BIN, NODE, `${FIXTURES}ok.js`]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /fixture-ok/);
  assert.equal((res.stdout.match(/Congratulations/g) ?? []).length, 1);
});

test("PTY: auto-import stays silent when already run under the wrapper", (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const res = runInPty([NODE, BIN, NODE, `${FIXTURES}ok_auto.js`]);
  assert.equal(res.status, 0, res.stderr);
  assert.equal((res.stdout.match(/Congratulations/g) ?? []).length, 1);
});

test("PTY: wrapper detects EADDRINUSE while nodemon-like child stays alive", (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const script =
    'console.error("Error: listen EADDRINUSE: address already in use :::5001");' +
    'setTimeout(() => process.kill(process.pid, "SIGINT"), 300);';
  const res = runInPty([NODE, BIN, NODE, "-e", script], {
    BUGLOL_RUNNING_AFTER_MS: "80",
  });
  assert.equal(res.status, 130, res.stderr);
  assert.match(res.stdout, /Port is busy/);
  assert.equal((res.stdout.match(/Port is busy/g) ?? []).length, 1);
  assert.ok(!res.stdout.includes("Congratulations"));
});

test("PTY: wrapper still reacts error when a running process fails", (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const slowFail = runInPty(
    [NODE, BIN, NODE, "-e", "setTimeout(() => { process.exit(1); }, 300)"],
    { BUGLOL_RUNNING_AFTER_MS: "80" },
  );
  assert.equal(slowFail.status, 1, slowFail.stderr);
  assert.match(slowFail.stdout, /Congratulat/);
  assert.match(slowFail.stdout, /Main bug hun re/);
});

test("PTY: auto-import reacts success while a long-running process is still alive", (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const slow = runInPty([NODE, `${FIXTURES}slow_auto.js`], {
    BUGLOL_RUNNING_AFTER_MS: "80",
  });
  assert.equal(slow.status, 0, slow.stderr);
  assert.match(slow.stdout, /Congratulat/);
  assert.equal((slow.stdout.match(/Congratulations/g) ?? []).length, 1);
});

test("PTY: auto-import reacts on success and crash without changing exit codes", (t) => {
  if (!usesPty) return t.skip("pseudo-terminal test needs a Unix pty");

  const ok = runInPty([NODE, `${FIXTURES}ok_auto.js`]);
  assert.equal(ok.status, 0, ok.stdout);
  assert.match(ok.stdout, /fixture-auto-ok/);
  assert.match(ok.stdout, /Congratulat/);

  const crash = runInPty([NODE, `${FIXTURES}crash_auto.js`]);
  assert.equal(crash.status, 1);
  assert.match(crash.stdout, /Main bug hun re/);
  assert.match(crash.stdout, /fixture-auto-boom/);
});

test("auto-import is silent when output is not a TTY", () => {
  const res = spawnSync(NODE, [`${FIXTURES}ok_auto.js`], { encoding: "utf8", env: cleanEnv });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /fixture-auto-ok/);
  assert.ok(!res.stdout.includes("Congratulat"));
});
