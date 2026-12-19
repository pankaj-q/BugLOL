#!/usr/bin/env node
// CLI wrapper: `buglol <command> [args...]`
// Spawns the command with inherited stdio (stderr piped only to sniff
// EADDRINUSE), propagates the exit code, then reacts to the outcome.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { constants } from "node:os";
import { fileURLToPath } from "node:url";

import { classify, isPortBusy } from "../src/detect.js";
import { runningAfterMs } from "../src/config.js";
import { react } from "../src/index.js";
import { enableEditorImages } from "../src/setup.js";

const MAX_STDERR_TAIL = 16 * 1024;
const HERE = dirname(fileURLToPath(import.meta.url));

function usage() {
  return [
    "Usage: buglol <command> [args...]",
    "",
    "Examples:",
    "  buglol node app.js",
    "  buglol npm run dev",
    "  buglol setup        enable crisp inline images in Cursor / VS Code",
    "",
    "Silent in CI, NO_COLOR, non-TTY, or with BUGLOL_DISABLED=1.",
  ].join("\n");
}

function version() {
  try {
    const pkg = JSON.parse(readFileSync(join(HERE, "..", "package.json"), "utf8"));
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

function signalExitCode(signal) {
  const num = constants.signals[signal];
  return num ? 128 + num : 1;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    process.stderr.write(usage() + "\n");
    process.exitCode = 1;
    return;
  }
  if (args[0] === "--help" || args[0] === "-h") {
    process.stdout.write(usage() + "\n");
    return;
  }
  if (args[0] === "--version" || args[0] === "-v") {
    process.stdout.write(version() + "\n");
    return;
  }
  if (args[0] === "setup" || args[0] === "--setup") {
    const results = enableEditorImages(process.env);
    let errors = 0;
    for (const result of results) {
      if (result.error) {
        errors += 1;
        process.stdout.write(`buglol: could not update ${result.file}: ${result.error}\n`);
      } else {
        const state = result.changed ? "enabled" : "already enabled";
        process.stdout.write(`buglol: ${state} inline terminal images in ${result.file}\n`);
      }
    }
    if (results.length > 0 && errors < results.length) {
      process.stdout.write("Restart your editor terminal to apply.\n");
    }
    if (results.length > 0 && errors === results.length) process.exitCode = 1;
    return;
  }
  if (args[0] === "--") args.shift();
  if (args.length === 0) {
    process.stderr.write(usage() + "\n");
    process.exitCode = 1;
    return;
  }

  const [command, ...commandArgs] = args;
  const nested = process.env.BUGLOL_WRAPPED === "1";
  let stderrTail = "";
  let spawnError = null;
  let child;

  try {
    child = spawn(command, commandArgs, {
      stdio: ["inherit", "inherit", "pipe"],
      shell: false,
      env: { ...process.env, BUGLOL_WRAPPED: "1" },
    });
  } catch (error) {
    spawnError = error;
  }

  if (!child) {
    process.stderr.write(`buglol: ${spawnError?.message ?? "failed to spawn command"}\n`);
    process.exitCode = spawnError?.code === "ENOENT" ? 127 : 1;
    if (!nested) await react("error");
    return;
  }

  let signalCount = 0;
  const forwardSignal = (signal) => {
    signalCount += 1;
    try {
      const running = child.exitCode === null && child.signalCode === null;
      if (running) child.kill(signalCount > 1 ? "SIGKILL" : signal);
    } catch {
      // ignore
    }
  };
  const onSigint = () => forwardSignal("SIGINT");
  const onSigterm = () => forwardSignal("SIGTERM");
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigterm);

  // Dev servers and watchers never exit on success, and tools like nodemon
  // also stay alive after EADDRINUSE. Detect port conflicts as soon as they
  // hit stderr, cancel the success timer, and react only once.
  let runningSuccessShown = false;
  let portShown = false;
  let runningReaction = null;
  let portReaction = null;
  let runningTimer = null;

  const showPortOnce = () => {
    if (portShown) return;
    portShown = true;
    if (runningTimer) {
      clearTimeout(runningTimer);
      runningTimer = null;
    }
    const previous = runningReaction ?? Promise.resolve();
    portReaction = previous.then(() => react("port")).catch(() => {});
  };

  if (child.stderr) {
    child.stderr.on("data", (chunk) => {
      try {
        process.stderr.write(chunk);
      } catch {
        // ignore
      }
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-MAX_STDERR_TAIL);
      if (!nested && !portShown && isPortBusy(stderrTail)) showPortOnce();
    });
  }

  // If the child is still alive after a short grace period, react once as
  // success ("code is running"); the timer is unref'd so it never delays a
  // normal exit.
  const graceMs = runningAfterMs(process.env);
  if (!nested && graceMs > 0) {
    runningTimer = setTimeout(() => {
      runningTimer = null;
      if (!portShown && child.exitCode === null && child.signalCode === null) {
        runningSuccessShown = true;
        runningReaction = react("success").catch(() => {});
      }
    }, graceMs);
    runningTimer.unref?.();
  }

  const { code, signal } = await new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    child.once("error", (error) => {
      spawnError = error;
      finish({ code: null, signal: null });
    });
    child.once("close", (exitCode, exitSignal) => finish({ code: exitCode, signal: exitSignal }));
  });

  process.removeListener("SIGINT", onSigint);
  process.removeListener("SIGTERM", onSigterm);
  if (runningTimer) clearTimeout(runningTimer);

  if (spawnError) {
    process.stderr.write(`buglol: ${spawnError.message}\n`);
  }

  if (code !== null && code !== undefined) {
    process.exitCode = code;
  } else if (signal) {
    process.exitCode = signalExitCode(signal);
  } else {
    process.exitCode = spawnError?.code === "ENOENT" ? 127 : 1;
  }

  const kind = nested ? null : classify({ code, signal, stderr: stderrTail, error: spawnError });
  if (kind === "port" && portShown) {
    await portReaction;
  } else if (kind === "success" && runningSuccessShown) {
    await runningReaction;
  } else if (kind) {
    await portReaction;
    await runningReaction;
    await react(kind);
  }
}

try {
  await main();
} catch (error) {
  // Wrapper must never crash: report minimally and exit non-zero.
  try {
    process.stderr.write(`buglol: ${error?.message ?? error}\n`);
  } catch {
    // ignore
  }
  if (process.exitCode === undefined || process.exitCode === 0) process.exitCode = 1;
}
