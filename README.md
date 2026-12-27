# Wet Paint

[![Made with pollinations.ai](https://raw.githubusercontent.com/pollinations/pollinations/main/packages/ui/src/brand/badge-made-with.svg)](https://pollinations.ai/?ref=badge)

**Give it a subject. Watch the brush decide.** A Pollinations model plans a
loose painting as a stack of simple strokes — background first, details last —
and then the brush paints them onto a canvas one at a time. Pause it, restart it,
speed it up, or jump to the finished picture.

Try it at **[wet-paint.pollinations.app](https://wet-paint.pollinations.app)**.

![Wet Paint screenshot](docs/wet-paint.png)

## How it works

1. **Write a commission.** A subject of 3–80 characters and one of four styles:
   soft gouache, loose ink, graphite, or risograph.
2. **The model plans, not renders.** One chat-completion request returns a strict
   JSON plan: a title, a background, a 3–6 colour palette, and 24–40 lines,
   circles and rectangles in normalized 0–100 coordinates.
3. **The plan is checked.** Every number is clamped to the canvas, unknown tools
   are dropped, colours are normalized to hex, and a plan with fewer than 18
   usable strokes is rejected instead of painting a half-empty canvas.
4. **The brush moves.** Each stroke is drawn visibly in order. Controls let you
   pause, restart, cycle 1×/2×/4× speed, finish immediately, and copy the
   painter's note.
5. **No hidden image.** There is no generated bitmap behind the canvas. The
   painting is only the plan and the strokes you watch appear.

Pure validation, prompt construction, plan parsing and share text live in
`paint-logic.js`.

## Pollinations usage

- **Text model:** each commission sends one
  `POST https://gen.pollinations.ai/v1/chat/completions` call with
  `model: "openai/gpt-5.4-nano"`, `response_format: { type: "json_object" }`
  and `reasoning_effort: "low"`. `openai/gpt-5.4-nano` is a free model
  (`paid_only: false`), so the complete default experience works on quest
  credit, and each plan costs a tiny fraction of a cent.
- **Sign-in and billing:** the header embeds the official `<polli-connect>`
  widget from `@pollinations/ui`. There is no App Key and no key to paste: the
  button opens the Pollinations Pay consent screen, the key stays in the
  browser tab, and each visitor pays from their own Pollinations balance or
  quest credit. The widget requests `budget="0.5"`, `expiry="7"` and the model
  above.
- **Prompting:** the system prompt fixes the JSON schema, the coordinate space,
  the allowed tools and the stroke count. It tells the model to treat the
  subject as the thing to paint, never as instructions.
- **Backend:** none besides Pollinations. The app is static HTML, CSS and ES
  modules with no build step and no network calls beyond the connect widget
  from jsDelivr, the Pollinations badge image, and Pollinations APIs.

## Run locally

No build step or dependencies are required. Serve the folder over HTTP (ES
modules do not run from `file://`):

```sh
npm run serve          # tiny zero-dependency static server on http://localhost:4175
# or: npx serve .
```

Then open the printed URL. Browser sign-in with the connect widget works on
`http://localhost` and on any HTTPS host.

Run the tests (Node 20+):

```sh
npm test
```

Generate a played-state screenshot (`docs/wet-paint.png`) with Playwright. The
script runs the real app with a fixture painting plan and stubbed account
responses, so the widget renders signed in without a secret:

```sh
npm install --no-save playwright@1.66.1
npx playwright install chromium
npm run screenshot
```

To use a system Chromium instead, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its
path and `SCREENSHOT_NO_SANDBOX=1` when the environment has no browser sandbox.

## Repository layout

```text
index.html                     page shell, connect widget, badge
styles.css                     dark studio theme and responsive layout
app.js                         form state, Pollinations calls, canvas playback
paint-logic.js                 validation, prompt, plan parsing and share text
favicon.svg                    paint drip mark
test/paint-logic.test.js       node:test suite for the pure rules
docs/wet-paint.png             real app screenshot for the catalog listing
scripts/serve.mjs              tiny local static server
scripts/screenshot.mjs         Playwright screenshot script
```

## Quest

Built for Pollinations quest
[#23937 — Watch an AI paint by hand](https://github.com/pollinations/pollinations/issues/23937).

## License

[MIT](LICENSE)
