// Public API. Orchestrates config + render. Never throws into user code.

/**
 * React to a process outcome by showing the matching GIF.
 *
 * @param {"success" | "error" | "port"} kind
 * @returns {Promise<void>}
 */
export async function react(kind) {
  // TODO: check config/env silence, map kind -> asset, call renderGif().
  // All errors must be swallowed (package fails silent, never crashes user code).
  void kind;
}
