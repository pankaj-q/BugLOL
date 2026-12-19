// Side-effect entry: `import "buglol/auto"`.
// Non-invasive hooks: never swallows errors, never changes the exit code.
// - success: plays the animation in `beforeExit` (exit code 0)
// - errors: draws a static frame synchronously in `uncaughtExceptionMonitor`
// - fallback: static frame in `exit` (explicit process.exit, fatal errors)

import { writeSync } from "node:fs";

import { isEnabledFor, isSilent, loadConfig, runningAfterMs } from "./config.js";
import { assetPath, captionText, headerText, react } from "./index.js";
import { renderGifStatic } from "./render.js";

const REGISTERED = Symbol.for("buglol.auto.registered");

if (!globalThis[REGISTERED]) {
  globalThis[REGISTERED] = true;
  if (process.env.BUGLOL_WRAPPED !== "1") installHooks();
}

function installHooks() {
  let shownSuccess = false;
  let shownError = false;

  const claim = (kind) => {
    if (kind === "success") {
      if (shownSuccess) return false;
      shownSuccess = true;
    } else {
      if (shownError) return false;
      shownError = true;
    }
    return true;
  };

  const allowed = (kind) => {
    try {
      return isEnabledFor(loadConfig(process.cwd()), kind) && !isSilent(process.env, process.stdout);
    } catch {
      return false;
    }
  };

  const reactSync = (kind) => {
    if (!claim(kind)) return;
    try {
      if (!allowed(kind)) return;
      const frame = renderGifStatic(assetPath(kind), {
        env: process.env,
        config: loadConfig(process.cwd()),
      });
      if (frame) writeSync(1, headerText(kind) + frame + captionText(kind));
    } catch {
      // ignore — exit is already in progress
    }
  };

  const reactAsync = async (kind) => {
    if (!claim(kind)) return;
    try {
      if (!allowed(kind)) return;
      await react(kind);
    } catch {
      // ignore
    }
  };

  // Long-running processes (dev servers, watchers) never reach beforeExit on
  // success; treat them as running after a short grace period. Timer is
  // unref'd so it never keeps a short-lived process alive.
  const graceMs = runningAfterMs(process.env);
  if (graceMs > 0) {
    const runningTimer = setTimeout(() => {
      void reactAsync("success");
    }, graceMs);
    runningTimer.unref?.();
  }

  process.on("uncaughtExceptionMonitor", () => reactSync("error"));
  process.on("beforeExit", (code) => {
    if (code === 0) void reactAsync("success");
  });
  process.on("exit", (code) => {
    reactSync(code === 0 ? "success" : "error");
  });
}
