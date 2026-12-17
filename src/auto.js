// Side-effect entry: `import "buglol/auto"`.
// Non-invasive hooks: never swallows errors, never changes the exit code.
// - success: plays the animation in `beforeExit` (exit code 0)
// - errors: draws a static frame synchronously in `uncaughtExceptionMonitor`
// - fallback: static frame in `exit` (explicit process.exit, fatal errors)

import { writeSync } from "node:fs";

import { isEnabledFor, isSilent, loadConfig } from "./config.js";
import { assetPath, captionText, headerText, react } from "./index.js";
import { renderGifStatic } from "./render.js";

const REGISTERED = Symbol.for("buglol.auto.registered");

if (!globalThis[REGISTERED]) {
  globalThis[REGISTERED] = true;
  installHooks();
}

function installHooks() {
  let reacted = false;

  const allowed = (kind) => {
    try {
      return isEnabledFor(loadConfig(process.cwd()), kind) && !isSilent(process.env, process.stdout);
    } catch {
      return false;
    }
  };

  const reactSync = (kind) => {
    if (reacted) return;
    reacted = true;
    try {
      if (!allowed(kind)) return;
      const frame = renderGifStatic(assetPath(kind));
      if (frame) writeSync(1, headerText(kind) + frame + captionText(kind));
    } catch {
      // ignore — exit is already in progress
    }
  };

  const reactAsync = async (kind) => {
    if (reacted) return;
    reacted = true;
    try {
      if (!allowed(kind)) return;
      await react(kind);
    } catch {
      // ignore
    }
  };

  process.on("uncaughtExceptionMonitor", () => reactSync("error"));
  process.on("beforeExit", (code) => {
    if (code === 0) void reactAsync("success");
  });
  process.on("exit", (code) => {
    reactSync(code === 0 ? "success" : "error");
  });
}
