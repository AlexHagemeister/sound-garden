# 🌱 Sound Garden

Every phone is an instrument. Pads, bass, bells, plucks, drums, choir and arps,
all locked to one key and one groove. Every note grows a glowing plant in your
colour on the big screen, and the room plays a garden into bloom.

## Run it

```bash
npm install
npm start
```

- **Big screen:** open http://localhost:8370/ on the laptop (share that window to
  the TV or projector). Click once anywhere to start the sound (browsers keep
  audio off until someone clicks).
- **Phones:** scan the QR code in the corner. Phones must be on the same Wi-Fi as the laptop.

Keys on the screen: **Q** hides or shows the QR, **F** toggles fullscreen.
`http://localhost:8370/?demo` adds seven pretend players jamming, for testing
without phones.

`npm test` runs the unit tests. `npm run e2e` is a headless smoke test: a screen and two
phones join and play, using your installed Chrome, on a server it starts itself. CI runs both
on every pull request.

Tap your name at the top of the phone to change what the big screen shows.
A phone that reloads or drops out for a few seconds keeps its colour and plants.

Settings (environment variables): `PORT` (default 8370), `HOST` to force the IP
in the QR code if it picks the wrong network interface, `JOIN_URL` to put a
whole different URL in the QR (a tunnel, say).

## How it fits together

```
server.js              static files + one WebSocket hub, QR code at /qr.svg
public/screen.html     the big screen: hosts the game in a frame, shows the QR
public/play.html       the phone: hosts the controller in a frame, joins the hub
public/clock.js        syncs each page's clock with the server's (for beat timing)
public/game/           the game itself (nearly unchanged from the original, see below)
public/sdk/            the vibenight SDK files the game and controller import
test/                  unit tests (npm test)
tools/test-server.mjs  starts the server on a spare port for tests
tools/e2e.mjs          headless smoke test (npm run e2e)
tools/beat-timing.mjs  measures phone beat dots against the sound (npm run beat-timing)
```

The game and its controller talk to their host pages with `postMessage`, the
way they did inside the party engine. `screen.html` and `play.html` play the
engine's part and relay over the WebSocket. Sound only ever plays on the big
screen.

The music lives in `public/game/`: `shared.js` (instruments), `music.js`
(key, scales), `band.js` (timing and the groove), `audio.js` (the synths),
`garden.js` (the visuals), `controller.html` (the phone interface).

## Where it came from

Sound Garden was written by **qemqemqem** as a piece for
[vibenight](https://github.com/qemqemqem/vibenight). `public/game/` was copied
from commit `608cdce` (the piece's last commit) and `public/sdk/` from `2fcd3da`
(the repo's head then); the SDK changed a lot between the two. The original piece metadata is in `ORIGIN-vibe.yaml`. The vibenight
repo has no license file, so ask the author before publishing this anywhere.

Changes from the original:

- New standalone server and host pages in place of the party engine.
- `game/main.js`: a click or keypress on the screen starts the audio, and each
  beat sent to the phones says when it will sound (`at`), so their beat dots light
  on time instead of early. Each beat also says whether the sound is on (`live`).
- `game/controller.html`: the playing surface (pads and hold-and-drag alike)
  can pulse softly in the player's colour on each beat, stronger on beat 1, and
  stays still while the screen's sound is off. Off by default, since it never
  felt in step with the sound; `/play?pulse` on the phone turns it on
  (`play.html` passes it to the controller).
- `game/garden.js`: `renamePlayer()`, so name changes show on screen. Every 5
  minutes the garden fades out and starts over from its first meadow, so a long
  session never turns into a mess (`?clear=<seconds>` on the screen page changes
  the interval, `0` turns it off; `game/main.js` passes it in).
  Players' plants stay about 10 seconds once grown (or let go), then fade away
  over 4, so new notes always show; only the ambient meadow piles up.
- It runs until you stop it, with no 90-second timer. The sky still warms from
  night to pre-dawn over the first 90 seconds, then stays.
