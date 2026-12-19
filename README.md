<div align="center">

<img src="https://raw.githubusercontent.com/pankaj-q/BugLOL/main/docs/logo.gif" width="120" alt="BugLOL" />

# BugLOL

**Instant terminal feedback for your code — a GIF when it runs, a GIF when it breaks, a GIF when the port is taken.**

[![npm version](https://img.shields.io/npm/v/@pankaj-q/buglol.svg)](https://www.npmjs.com/package/@pankaj-q/buglol)
[![CI](https://github.com/pankaj-q/BugLOL/actions/workflows/ci.yml/badge.svg)](https://github.com/pankaj-q/npmExtension/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18-339933.svg)](https://nodejs.org)
[![dependencies](https://img.shields.io/badge/runtime%20deps-1-important.svg)](package.json)

</div>

---

## Preview

<p align="center">
  <img src="https://raw.githubusercontent.com/pankaj-q/BugLOL/main/docs/preview.png" width="640" alt="BugLOL preview" />
</p>

| Outcome | Reaction |
| --- | --- |
| Code ran successfully | 🎉 *Congratulations, App Pro coder bn gye he* |
| Code crashed | 🐛 *Main bug hun re* |
| Port already in use | 🚧 *Port is busy. jaise wo busy rhti he - chal doosra try krle.* |

## Features

- **Zero configuration** — works the moment you run it
- **Two ways to use** — wrap any command, or add a single import
- **Smart detection** — success, crash, and `EADDRINUSE` port conflicts
- **Dev-server friendly** — if a process is still running after 2 seconds (server, watcher), it shows the success reaction once instead of waiting for an exit that never comes
- **Real GIFs in modern terminals** — native inline-image protocols for iTerm2, WezTerm, kitty, and Ghostty (full resolution, original animation)
- **Crisp images in Cursor / VS Code** — enable `terminal.integrated.enableImages` and BugLOL automatically renders the full-resolution cat there too (animated frame-by-frame). Run `buglol setup` to turn it on in one command.
- **Crisp on every laptop** — when the terminal has no native inline-image support, BugLOL opens the original animated GIF in your OS image viewer instead of showing a blurry downscaled version (skip it with `BUGLOL_VIEWER=0` or `"viewer": false`)
- **Terminal-only fallback** — if you force `BUGLOL_PROTOCOL=half` (or disable the viewer), BugLOL draws half-block (`▀`) ANSI art with truecolor → 256-color fallback, edge sharpening, real transparency, color-coded status headers (green success, red error, amber port busy), and full-terminal-height scaling
- **Respectful by default** — silent in CI, with `NO_COLOR`, on non-TTY output, or when disabled
- **Safe by design** — never crashes your app, never hides errors, never changes the exit code
- **Tiny** — ~83 KB packed, 1 pure-JS runtime dependency, no native modules
- **Typed** — ships TypeScript declarations out of the box

## Install

```bash
npm install --save-dev @pankaj-q/buglol
```

This installs the `buglol` command locally. Or run it ad hoc with `npx`:

```bash
npx @pankaj-q/buglol node app.js
```

## Usage

### 1. Wrapper command (recommended)

Prefix any command. Everything runs normally — GIFs react when it finishes.

```bash
npx buglol node server.js
npx buglol npm run dev
npx buglol npm test
```

The wrapper forwards stdin/stdout, passes stderr through untouched, preserves the
exact exit code, and forwards `SIGINT`/`SIGTERM`. It can also detect a busy port
because it sees the child's stderr.

Commands that finish react on exit. Long-running commands (dev servers,
watchers) never exit on success, so if the process is still alive after 2
seconds BugLOL shows the success reaction once — if it later crashes, the error
reaction still plays. Tune this with `BUGLOL_RUNNING_AFTER_MS`.

Use only one wrapper: either run `buglol <command>` directly (or wrap your npm
script), not both. Nested wrappers and auto-import inside a wrapper are detected
automatically so only one reaction plays.

### 2. Auto-import

Prefer no wrapper? Add one line at the top of your entry file:

```js
import "@pankaj-q/buglol/auto";
```

- Successful exit → animated reaction (in `beforeExit`)
- Still running after 2 seconds → success reaction once (for servers/watchers)
- Uncaught exception → static reaction drawn synchronously before the stack trace
- Exit code and behavior are never altered

> Port-conflict detection is only available in wrapper mode.

### Crisp inline images in Cursor / VS Code

In Cursor / VS Code with inline terminal images disabled, BugLOL opens the original GIF in your image viewer. To get the cat inline in the editor instead, run once:

```bash
npx buglol setup
```

This safely merges these settings into your installed Cursor / VS Code / Windsurf user settings:

```json
"terminal.integrated.enableImages": true,
"terminal.integrated.gpuAcceleration": "auto"
```

Restart the editor terminal afterwards. BugLOL will then automatically use the crisp xterm.js image protocol.

## Configuration

Create an optional `.buglolrc.json` in your project root:

```json
{
  "enabled": true,
  "success": true,
  "error": true,
  "port": true,
  "viewer": true
}
```

All keys are optional; invalid values are ignored.

### Environment variables

| Variable | Effect |
| --- | --- |
| `BUGLOL_DISABLED=1` | Disable all reactions |
| `NO_COLOR=1` | Disable all reactions |
| `CI=true` | Disable all reactions |
| `BUGLOL_PROTOCOL=half` | Force terminal half-block (`▀`) rendering (skip native protocols and the OS viewer) |
| `BUGLOL_PROTOCOL=iterm` | Force the iTerm2 inline-image protocol |
| `BUGLOL_PROTOCOL=kitty` | Force the kitty graphics protocol |
| `BUGLOL_PROTOCOL=xterm` | Force the xterm.js image protocol (Cursor / VS Code with images enabled) |
| `BUGLOL_RUNNING_AFTER_MS=0` | Disable the early success reaction for long-running processes |
| `BUGLOL_RUNNING_AFTER_MS=5000` | Change how long a process must stay alive before success is shown (default `2000`) |
| `BUGLOL_VIEWER=0` | Disable the OS image-viewer fallback and use half-block rendering instead |

**BugLOL** is also automatically silent when stdout is not a TTY (pipes, files, test runners).

## How it works

**BugLOL** picks the best renderer for your terminal automatically:

- **iTerm2 / WezTerm** → the original animated GIF is sent via the iTerm2 inline-image protocol (OSC 1337) at full resolution.
- **kitty / Ghostty** → every GIF frame is encoded to PNG in memory and sent with the kitty graphics protocol, with per-frame delays, finite looping, and transparency.
- **Cursor / VS Code** (when `terminal.integrated.enableImages` is `true` and GPU acceleration is on) → each frame is sent to the xterm.js image addon sized to your terminal, replacing the previous frame in place for animation. BugLOL reads the editor settings to detect this automatically; set `BUGLOL_PROTOCOL=xterm` if you use a custom profile or workspace setting it can't see.
- **Everything else** (plain VS Code/Cursor with images off, macOS Terminal.app, Windows Terminal, tmux/screen) → BugLOL launches the original animated GIF in the OS default image viewer (`open` on macOS, `start` on Windows, `xdg-open` on Linux) as a detached, non-blocking process. The file is never downscaled, so it stays completely crisp. The original GIF is opened in a GUI only on a local desktop session; over SSH, in CI, or with no display it is skipped.
- **Half-block fallback** — when the OS viewer is disabled (`BUGLOL_VIEWER=0` or `"viewer": false`), on headless/SSH machines, or when `BUGLOL_PROTOCOL=half` is set, the GIF is decoded with [`gifuct-js`](https://www.npmjs.com/package/gifuct-js), area-downsampled, lightly sharpened, and drawn as half-block (`▀`) ANSI frames using as much of the terminal as possible. Colors are detected automatically: 24-bit truecolor where supported, otherwise a nearest-match xterm-256 palette.

Each reaction starts with a colored status line (`● SUCCESS` green, `● ERROR` red, `● PORT BUSY` amber), and the caption below matches that color. Animation is capped at 2 seconds, the cursor is hidden only while playing and always restored, and the final frame stays on screen with the caption underneath.

No images are downloaded, no telemetry is collected, and nothing is written outside your terminal (except the opt-in `buglol setup` settings update).

## Customize the GIFs

The package ships three small optimized GIFs in `assets/`:

| File | Shown when |
| --- | --- |
| `assets/success.gif` | Command exits with code `0`, or keeps running past the grace period |
| `assets/error.gif` | Command exits non-zero or throws |
| `assets/port.gif` | `EADDRINUSE` / "address already in use" |

To use your own, replace a file with the same name (transparent GIF, ideally ≤ 128 px per side and ≤ 2.5 s per loop). Run the asset check to validate:

```bash
npm run check:assets
```

## Development

```bash
npm test                # unit + integration + pseudo-terminal tests
npm run check:assets    # validate GIF dimensions, duration, size, looping
python3 scripts/gen_assets.py   # regenerate assets from scripts/sources/ (macOS: uses Vision for background removal)
```

Project layout:

```
bin/buglol.js     CLI wrapper
src/index.js      react(kind) orchestration + captions
src/auto.js       import-side-effect process hooks
src/detect.js     pure outcome classifier
src/render.js     GIF decoding + renderer dispatch + half-block ANSI animation
src/native.js     iTerm2 / kitty / xterm.js inline-image protocols + PNG encoder
src/viewer.js     OS image-viewer fallback for terminals without inline images
src/setup.js      one-time editor settings merge for crisp inline images
src/config.js     config loading + silence checks
assets/           bundled GIFs (shipped)
docs/             preview + logo (not shipped)
scripts/          asset generator + validation
fixtures/, test/  test helpers and suites
```

## Requirements

- Node.js 18 or newer
- A terminal:
  - **Real inline GIFs:** iTerm2, WezTerm, kitty, Ghostty (not inside tmux/screen)
  - **Crisp inline frames:** Cursor / VS Code with `"terminal.integrated.enableImages": true` and GPU acceleration enabled (run `buglol setup`)
  - **Crisp OS viewer fallback:** any other local desktop terminal — opens the original GIF in the system image viewer
  - **Half-block fallback (any 256-color terminal):** `BUGLOL_VIEWER=0`, `BUGLOL_PROTOCOL=half`, SSH/headless sessions, and most others

## License

[MIT](LICENSE)
