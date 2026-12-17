// Terminal rendering: capability detection + half-block ANSI GIF animation.
// MVP renders via half-block only; native protocols (iTerm2/kitty/sixel) come later.

/**
 * Render one animated GIF to the terminal.
 *
 * @param {string} gifPath
 * @param {{ position?: "bottom" | "top" }} [options]
 * @returns {Promise<void>}
 */
export async function renderGif(gifPath, options = {}) {
  // TODO: decode with gifuct-js, downsample, draw half-block frames with a hard
  //       duration cap, always restore cursor. Swallow all errors.
  void gifPath;
  void options;
}
