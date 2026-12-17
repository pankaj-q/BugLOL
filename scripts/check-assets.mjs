#!/usr/bin/env node
// Validates bundled GIF assets and keeps the package small.
// Checks: file exists, decodable GIF, size <= 128px, loop forever,
// duration <= 2.5s, each file <= 120 KB, total <= 300 KB.
// Exit code 0 = ok, 1 = problems found.

import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseGIF, decompressFrames } from "gifuct-js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, "assets");
const NAMES = ["success", "error", "port"];

const MAX_SIDE = 128;
const MAX_FILE_KB = 120;
const MAX_TOTAL_KB = 300;
const MAX_DURATION_MS = 2500;
const KB = 1024;

const problems = [];
let totalBytes = 0;

/** True when the GIF has a NETSCAPE2.0 application extension with loop count 0 (forever). */
function loopsForever(raw) {
  const marker = Buffer.from("NETSCAPE2.0", "ascii");
  const idx = raw.indexOf(marker);
  if (idx === -1) return false;
  const count = raw[idx + 13] | (raw[idx + 14] << 8);
  return count === 0;
}

for (const name of NAMES) {
  const file = join(ASSETS, `${name}.gif`);
  let bytes;
  try {
    bytes = statSync(file).size;
  } catch {
    problems.push(`${name}.gif: missing`);
    continue;
  }
  totalBytes += bytes;
  const kb = bytes / KB;

  const raw = readFileSync(file);
  let gif;
  let frames;
  try {
    gif = parseGIF(raw);
    frames = decompressFrames(gif, true);
  } catch (error) {
    problems.push(`${name}.gif: cannot decode (${error?.message ?? error})`);
    continue;
  }

  const width = gif.lsd.width;
  const height = gif.lsd.height;
  const duration = frames.reduce((sum, f) => sum + (Number(f.delay) || 0), 0);

  if (frames.length === 0) problems.push(`${name}.gif: no frames`);
  if (width > MAX_SIDE || height > MAX_SIDE) {
    problems.push(`${name}.gif: ${width}x${height} exceeds ${MAX_SIDE}px`);
  }
  if (!loopsForever(raw)) {
    problems.push(`${name}.gif: missing infinite NETSCAPE loop extension`);
  }
  if (duration > MAX_DURATION_MS) {
    problems.push(`${name}.gif: duration ${duration}ms exceeds ${MAX_DURATION_MS}ms`);
  }
  if (kb > MAX_FILE_KB) {
    problems.push(`${name}.gif: ${kb.toFixed(0)} KB exceeds ${MAX_FILE_KB} KB`);
  }

  console.log(
    `  ${name.padEnd(8)} ${String(width).padStart(3)}x${String(height).padEnd(3)}  ` +
      `${String(frames.length).padStart(2)} frames  ${String(duration).padStart(4)}ms  ` +
      `${kb.toFixed(0).padStart(3)} KB`,
  );
}

const totalKb = totalBytes / KB;
console.log(`  ${"total".padEnd(8)} ${totalKb.toFixed(0)} KB`);
if (totalKb > MAX_TOTAL_KB) {
  problems.push(`total GIF size ${totalKb.toFixed(0)} KB exceeds ${MAX_TOTAL_KB} KB`);
}

if (problems.length > 0) {
  console.error("\nAsset check failed:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("\nAsset check passed.");
