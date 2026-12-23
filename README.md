# Keygrip

A camera-move studio. Pick a move, see it live on a 3D set or your own photo, then render the clip or send the shot to an AI video model.

Keygrip covers the same ground as tools like Higgsfield, but the name, design, sets and code are its own. It isn't affiliated with Higgsfield.

## Run it

You need Node 20.12 or newer. There is nothing to install.

```bash
npm start
```

Then open http://localhost:5173.

## What it does

- **20 camera moves**, such as crash zoom, dolly zoom, full orbit, frozen time and drone dive. Set the strength and mix in a second move.
- **Floor plan** of the camera path, height and lens, in step with the preview.
- **Three 3D sets**, or your own photo with estimated depth.
- **Render here**: records the shot in your browser as MP4 or WebM. Free, with no upload.
- **Shoot with AI**: sends the prompt, the camera move and an optional first frame to Hailuo 02 Draft (lowest cost), Kling 3 Pro, Seedance 2.0 Fast, Hailuo 2.3 or Nano Banana 2 (stills).
- **Takes**: a library kept in this browser, with download, delete and "Use this set-up".

## Turn on AI shots

These run on your own [fal.ai](https://fal.ai) account and cost money per shot.

```bash
cp .env.example .env
```

Put your key in `.env` as `FAL_KEY`, then restart. The key stays on the server, which only answers pages opened on the same computer.

## Limits

- Depth in photos is estimated from where you click, not measured. Big moves on a photo are scaled down.
- There are no accounts, credits or payments. To host this for other people, add sign-in and spending limits first, because every AI shot is charged to your key.

## Code

| Path | Purpose |
| --- | --- |
| `public/moves.js` | The camera moves, as plain maths |
| `public/sets.js`, `public/stage.js` | The 3D sets, and the renderer for sets and photos |
| `public/plan.js` | Floor plan and move sketches |
| `public/app.js`, `public/takes.js` | Interface and saved takes |
| `lib/models.js`, `lib/fal.js`, `server.js` | AI models, fal.ai client and local server |

```bash
npm test
```

Third-party files: three.js (MIT) in `public/vendor`, Archivo (SIL OFL) in `public/fonts`.
