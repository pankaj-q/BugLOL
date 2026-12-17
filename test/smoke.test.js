import test from "node:test";
import assert from "node:assert/strict";

import { react } from "../src/index.js";
import { classify } from "../src/detect.js";
import { DEFAULT_CONFIG, loadConfig, isSilent } from "../src/config.js";
import { renderGif } from "../src/render.js";

test("boilerplate exports exist", () => {
  assert.equal(typeof react, "function");
  assert.equal(typeof classify, "function");
  assert.equal(typeof loadConfig, "function");
  assert.equal(typeof isSilent, "function");
  assert.equal(typeof renderGif, "function");
  assert.equal(DEFAULT_CONFIG.enabled, true);
});
