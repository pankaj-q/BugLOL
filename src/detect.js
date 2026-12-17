// Pure outcome classifier — no I/O, no side effects.

/**
 * @typedef {"success" | "error" | "port" | null} Outcome
 */

const PORT_BUSY_RE = /EADDRINUSE|address already in use/i;
const USER_CANCEL_SIGNALS = new Set(["SIGINT", "SIGTERM"]);

/**
 * True when the text looks like a "port already in use" failure.
 *
 * @param {unknown} text
 * @returns {boolean}
 */
export function isPortBusy(text) {
  return typeof text === "string" && PORT_BUSY_RE.test(text);
}

/**
 * Classify a finished process outcome.
 *
 * Priority: port busy > user cancel (silent) > spawn error > exit code.
 *
 * @param {{
 *   code?: number | null,
 *   signal?: string | null,
 *   stderr?: string,
 *   error?: { code?: string, message?: string } | null,
 * }} [outcome]
 * @returns {Outcome}
 */
export function classify(outcome = {}) {
  const { code = null, signal = null, stderr = "", error = null } = outcome;

  const combined = [stderr, error?.code, error?.message].filter(Boolean).join("\n");
  if (isPortBusy(combined)) return "port";

  if (signal && USER_CANCEL_SIGNALS.has(signal)) return null;

  if (error) return "error";

  if (code === 0) return "success";
  if (code === null || code === undefined) {
    return signal ? "error" : null;
  }
  return "error";
}
