# gifrun

Show a coding-preview GIF when your code runs, crashes, or a port is busy.

> Work in progress — boilerplate scaffolded, logic coming next.

## Usage

```bash
npx gifrun node app.js
npx gifrun npm run dev
```

Or opt in from code:

```js
import "gifrun/auto";
```

## Behavior

| Outcome | Reacts with |
| --- | --- |
| Exit code `0` | success GIF + "Code is running" |
| Non-zero exit / uncaught error | error GIF |
| `EADDRINUSE` | port-busy GIF |

Silent in CI, `NO_COLOR`, non-TTY, or when `GIFRUN_DISABLED=1`.

## Config (optional)

`.gifrunrc.json`:

```json
{
  "enabled": true,
  "success": true,
  "error": true,
  "port": true,
  "position": "bottom"
}
```

## Development

```bash
npm test
npm run check:assets
```
