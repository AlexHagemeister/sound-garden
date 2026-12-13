# Sound Garden

A room-scale music toy. One laptop runs the big screen (shared to a TV or
projector) and plays all the sound. Everyone else scans the QR code on the screen
and their phone becomes an instrument: bells, pads, drums, pluck, bass, choir,
arp. Every note grows a glowing plant in that player's colour.

The feel is the point. It's a toy for a room of people, most of them not
musicians. Nothing anyone plays should sound wrong, joining should take one
scan, and the screen should be beautiful to look at even when nobody is playing.
Protect that vibe when changing things.

Status: provisional, a private repo (github.com/AlexHagemeister/sound-garden).
Built for play and tinkering, not production.

## Run and check

```bash
npm install      # the test drives your installed Google Chrome; no browser download
npm start        # http://localhost:8370/ is the screen; phones join at http://<LAN IP>:8370/play
npm run e2e      # with the server running: one headless screen plus two phones tap, drag, and count notes
                 # (URL=... points it elsewhere; exits 1 on a page error or if no notes grew)
```

- The screen needs one click before it makes sound (browser autoplay rules).
- `/?demo` adds seven pretend players for testing without phones.
- Keys on the screen: Q toggles the QR code, F toggles fullscreen.
- `.claude/launch.json` has a `sound-garden` preview entry for the desktop app.
- Debugging beat timing on a real phone: open `/play?debug` for a readout (beats in, beats passed to the dots,
  last hold in ms, clock offset), and start the server with `SG_DEBUG=1` to log each phone's clock pings.
  On 2026-12-12 Alex's iPhone once stopped getting beats (chord and dots frozen, taps still played) until a
  server restart; the cause was not found. If it recurs, get the `?debug` readout first.
- Environment variables: `PORT` (8370), `HOST` (forces the IP in the QR code), `JOIN_URL` (puts a whole different URL in the QR code).
- After changing `server.js`, restart the server. Pages and game files only need a browser reload.
- Test against a second server (`PORT=8371 node server.js`, then `URL=http://localhost:8371 npm run e2e`)
  whenever Alex may be playing: test phones on the live server join his game,
  and only the first screen's beats reach phones.
- To check that a change works, run `npm run e2e` and look at the screenshots it saves (`/tmp/sg-screen.png`, `/tmp/sg-phone.png`). A clean run prints `errors: none`, and the `after` line shows the note count going up. Phones need the same Wi-Fi as the laptop, and real audio can only be judged by ear, so say what the test can't cover.

## Layout

```
server.js            static files, one WebSocket hub at /ws, QR at /qr.svg, /info
public/screen.html   big screen: hosts the game in an iframe, QR overlay, click-to-start-sound
public/play.html     phone: hosts the controller in an iframe, name bar, joins the hub
public/clock.js      server-clock sync (NTP-style pings) used by screen and phone
public/game/         the game (from vibenight, nearly unchanged)
  main.js            wires the SDK to band and garden
  shared.js          instrument list and the phone↔screen message shapes
  music.js           key (D minor), the chord loop, the safe scale for each chord
  band.js            timing: the 16th-note grid, snapping taps onto it, the backing bed
  audio.js           every sound, synthesized live with Web Audio (no samples), plus the mix chain
  garden.js          all the visuals (canvas 2D)
  controller.html    the phone interface (instrument picker, pads, XY surfaces)
  demo.js            ?demo pretend band
public/sdk/          vibenight SDK files the game imports from /sdk/ (vendored from 2fcd3da, unchanged)
tools/e2e.mjs        headless smoke test
tools/beat-timing.mjs  phone beat dots vs the sound, in ms (SKEW= and JITTER= for hard cases)
```

How the pieces connect: the game and controller still speak the vibenight
`postMessage` protocol to their parent page, as they did inside the party
engine. `screen.html` and `play.html` stand in for the engine and relay over the
WebSocket. Phone input goes to every screen. Messages from the game to phones
are forwarded only from the first screen that connected, so two screens don't
double them. Phone ids are kept in localStorage, and a dropped phone keeps its
slot and colour for 8 s.

Beat timing: the game schedules music about 0.2 s ahead, so a "beat" message
reaches phones before the beat sounds. Each beat message carries `at` (when it
leaves the speakers, epoch ms on the screen's machine). `screen.html` adds `st`
(the same moment on the server's clock), and `play.html` holds the message until
`st` on its own synced clock, so the dots light with the sound. Measured on
2026-12-12: before, dots lit about 290 ms early; after, within a few ms, and
within about 30 ms with 0-80 ms of random network lag. Neither `at` nor the
clock covers delay added by the speakers past what the browser reports
(`outputLatency`), such as a receiver or AirPlay audio.

## Gotchas already hit

- The host pages must attach their `message` listener before the iframe loads.
  If they don't, the controller's `hello` is lost, it never gets its player, and
  every phone shows the default blue. `play.html` sets `pad.src` only after the
  listener is attached.
- The click that starts the sound has to land inside the game's iframe for the
  browser to allow audio. `main.js` resumes the AudioContext on pointerdown or
  keydown. The overlay in `screen.html` is `pointer-events: none` on purpose, so
  clicks pass through to the game.
- The game's names come from the player object it was given at join. A rename goes
  through `garden.renamePlayer()`.
- `window.__sg` in `game/main.js` was a debug handle in the original, but the
  host pages now depend on it: `screen.html` reads `__sg.ac.state` for the sound
  overlay and calls `__sg.garden.renamePlayer`, and `tools/e2e.mjs` reads it to
  count notes. Don't remove or rename it.

## Open threads

- Issue #1 (parked until Alex has played it with a room): drum taps feel late,
  because `band.js` holds each tap until the next 16th note, which averages about
  110 ms late. The ideas: make the beat visible (phones keep time locally, in sync
  with the speakers), snap to the nearest step using the time the finger landed,
  snap differently per instrument, a step-sequencer mode for drums, and ways to
  control tempo without people fighting over it.
- Showing it on a TV (tried 2026-12-12 on Alex's bedroom Vizio): casting the
  screen page with `catt cast_site` shows the garden and draws every note, but
  plays no sound. The TV loads the page itself, and its browser blocks audio
  without a click. The TV-control plumbing (waking the TV, catt, its address)
  is on the exocortex vault's wiki page `wiki/agent/vizio-tv-control.md`. What
  works instead: the screen page in a Mac browser, shown on the TV over AirPlay
  or HDMI. Or, unbuilt: cast the picture and play the sound from a Mac tab, which
  needs one shared beat clock from the server so the two stay in step.
- Hosting: Railway or Fly would work, Vercel wouldn't (it can't hold the
  WebSocket connections). It needs `JOIN_URL`, or a server that reads its public
  address from the request.

## Origin and license

The game was written by qemqemqem as a piece for vibenight
(github.com/qemqemqem/vibenight, copied 2026-12-12: `public/game/` from commit
608cdce, the piece's last commit, and `public/sdk/` from 2fcd3da, the repo's head). The original metadata is in `ORIGIN-vibe.yaml`. vibenight has no
license file, so don't make this repo public or publish it without asking the
author. The README lists every change made to the original files. Keep that list
current when you touch `public/game/` or `public/sdk/`.

<!-- gnadd:conventions -->
## GNADD

This repo runs GNADD (Git-Native Agent-Driven Development): GitHub issues,
branches, PRs, and git history are the sole system of record. No task files,
no progress notes. Start every session with `/prime-gnadd`. Every change
lands through an issue, a branch, and a PR, or through `/quickfix-gnadd` for
a trivial one. Project intent lives in `VISION.md` when present.

Preview launch: npm start, then open http://localhost:8370/ (phones join via the QR on screen)
Worktree setup: npm install
<!-- /gnadd:conventions -->
