// Pure outcome classifier — no I/O, no side effects.

/**
 * @typedef {"success" | "error" | "port" | null} Outcome
 */

/**
 * Classify a finished process outcome.
 *
 * @param {{ code: number | null, stderr?: string }} outcome
 * @returns {Outcome}
 */
export function classify(outcome) {
  // TODO: EADDRINUSE / "address already in use" -> "port";
  //       code === 0 -> "success"; any other non-zero / signal -> "error".
  void outcome;
  return null;
}
