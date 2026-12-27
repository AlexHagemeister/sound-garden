# Sound Garden

A room-scale music toy. One laptop runs the big screen (shared to a TV or
projector) and plays all the sound. Everyone else scans the QR code on the screen
and their phone becomes an instrument: bells, pads, drums, pluck, bass, choir,
arp, lead. Every note grows a glowing plant in that player's colour.

The feel is the point. It's a toy for a room of people, most of them not
musicians. Nothing anyone plays should sound wrong, joining should take one
scan, and the screen should be beautiful to look at even when nobody is playing.
Protect that vibe when changing things.

Status: provisional, a public repo (github.com/AlexHagemeister/sound-garden).
Built for play and tinkering, not production. It's a sandbox: Alex tries several
directions at once, and main is the version that always works for a room (see
"Experiments" under "How work happens").

## The look, and its limits

The garden is a real-time 3D scene, and the phone is a window onto the same meadow (from `exp/immersive`, brought to
main on 2026-12-25 at Alex's word). **Read `docs/art-direction.md` before changing how anything looks,** and again
after a compaction. It holds the look and Alex's words. The fixed limits:

- The sounds are being polished with Alex, one at a time, by his ear (since 2026-12-26; the bass came first). Change the ones
  he names, measure with `npm run mix`, and let him listen before it merges. The music scheme (`music.js`, `song.js`) stays as it is.
- Music timing holds under full visual load. `band.tick()` shares the drawing thread and has about 0.2 s of
  lookahead, so one long frame makes notes late and an agent can't hear it. Build every geometry, texture and
  shader at load; a note may only write numbers into buffers that already exist. Measure with a full `?demo` room.
- Joining stays one scan. Every note grows something in its player's colour. The player list, chord display,
  song countdown and QR code keep working.
- 60 fps at 1080p on an M1 Pro, scaling resolution on bigger displays. Trust no frame rate until the renderer
  string names the Apple GPU.
- Easy on the machine: about 60 pictures a second on any display (a whole share of its refresh, so 75 on a 75 Hz one), and about 30 once nobody has played for 8 s (`pace.js`). Judge the
  load in watts, not by Activity Monitor's percentage: the card slows down when it can, so it reads 70 to 100% busy while
  working at about a third of its strength. On 2026-12-25 at 2352x1323: 12 W with people playing, 7 W with nobody (12.5 W before it
  rested), 1 W with the garden closed.
- Phones stay light and instant. They load over plain `http` on the LAN, so no WebGPU, and iPhone Safari must work.
- No build step, and it works offline. Open-source npm code is fine: what the browser needs is vendored under
  `public/` with its licence file. Art is procedural. List any asset worth downloading for Alex; don't download it.
- Ports 8370 and 8372 are Alex's; never test on them.
- CI has no GPU, so a low-quality mode has to run there. Never loosen the e2e timing checks to pass.

## Run and check

```bash
npm install      # the test drives your installed Google Chrome; no browser download
npm start        # http://localhost:8370/ is the screen; phones join at http://<LAN IP>:8370/play
npm test         # unit tests, a few seconds: music, band timing, clock sync, server
npm run e2e      # browser smoke test: one headless screen plus two phones tap, drag, paint a drum
                 # sequence, lock and wake, change song, and outlive a server restart
                 # (starts its own server on a spare port; URL=... points it at a running one instead;
                 #  exits 1 on a page error or if no notes grew)
GARDENS=many npm run e2e   # the same on a server with many gardens, as on the public site
npm run test:all # both, as CI runs them
npm run frame-timing # does drawing ever make the music late? run it alone, about 40 s
```

- Alex starts it with an app, not the terminal: *Sound Garden* in `~/Applications`, made by `npm run mac-app` (`tools/mac-app/`).
  Opening it runs the server from the folder it was made in, so make it only from `~/dev/sound-garden`, never from a worktree;
  quitting it stops the server. The app holds copies of `garden.sh` and the icon: make it again after changing either. Its log is
  `~/Library/Logs/Sound Garden.log`. To try a change: `PORT=8391 tools/mac-app/build.sh <folder>`.
- The screen needs one click before it makes sound (browser autoplay rules).
- `/?demo` adds eight pretend players for testing without phones.
- `/?clear=<seconds>` sets how long a song lasts (default 180). Then the next one starts (new key,
  chords and tempo), and the garden fades out and starts over with it (`0`: one song forever, so nothing changes).
- The song cycle: key, chord progression and tempo all change together, on a new song's first beat, and
  hold until the next (Alex's rule, 2026-12-16). Each steps round its own circle. All the knobs are in
  `SONG` at the top of `public/game/song.js`, and each can be set from the screen URL
  to try a rule without code: for `tempo`, `key` and `progression`, `?tempo=100` (start), `?tempos=80,120`
  (the values), `?tempoStep=3`, `?tempoEvery=2` (0 never), `?tempoClock=loop|song`,
  `?tempoOrder=random`. `?progressions=sky` plays only Sky, `?keyEvery=0` holds the key,
  `?keyClock=loop&keyEvery=2&progressionClock=loop&progressionEvery=3` is the old rule, where they change inside a song too,
  `?seed=<n>` repeats a random run. The five progressions are in `public/game/music.js`; a new one
  needs a name, a mode, and chords that end on the V7sus4.
- Breath, the transition between songs: the drum loops rest for the new song's first 4 bars, then come back on
  beat 1. Live drum taps still play. A soft noise rises over the old song's last 8 bars (slow, then steep: Alex wants tension, then release; above the music, or it is only heard once the music stops, and seems to start late), peaks on the new song's
  first beat and washes out during the rest. A ring fills round the moon, the new meadow sprouts, and phones count down.
  `?breath=<bars>` sets the length (0 to 8, always leaving the loops two bars of the shortest progression), `?rise=<bars>` the noise's rise (0 to 8, 0 for neither noise nor change; shorter in a song too short for it, so the last change is over a bar before) and `?riseLevel=` its loudness (0 to 2, default 0.3);
  over those bars one of five changes comes over the band, shuffled and never twice in a row (Alex's idea: "think of like dj transtions", a long build and a release, and what drops, drops when the drums come back, never onto pads alone): `breeze` (only the noise), `dive`,
  `lift`, `wash`, `chimes`; `?change=dive` (or `dive,lift`) picks. `?transition=none` turns it all off. The knob is `TRANSITION` in
  `public/game/song.js`. To hear it soon: `/?demo&clear=1&progressions=lament` changes song every 14 to 24 s.
- Each song has another drum kit, shuffled, never the same twice in a row, from its first beat (Alex's word, 2026-12-27): his picks from six drum machines
  (TR-808, TR-909, LinnDrum, DMX, SP-12, MPC-60) or `garden`, the drums made live. The quiet garden's percussion plays it too. `?kit=TR-808` (or `DMX,garden`) picks.
  `npm run kits` makes `public/kits/` from the sample folder on his Mac, and mixes it; it is only needed after changing a pick or a level in `tools/kits.mjs`.
  Measure with `KIT=TR-808 SOLO=drums,mix npm run mix`.
- `?dim=<0 to 0.8>` on the screen sets how far the plants are dimmed into the night (default 0.25; 0 is brightest).
- `?quality=high|low` on the screen picks how much the 3D picture draws. Left out, a machine with no graphics card
  (CI) gets `low`, and `high` is drawn smaller for a while if frames come slowly; `?quality=high` in the address holds it at full size. The numbers are `QUALITY` at the top of `public/game/world/view.js`.
- `?wind=<0 to 2>` on the screen sets how far the slow swells of air lean things over (default 1, 0 for none). Alex wants the
  whole scene mellow: idle motion slow enough to miss, and nothing bright or quick but a player's own plant arriving.
- The drums open on Loop, with Fill (the drums to tap) second, and the hints lead from one to the other (Alex, 2026-12-27: a basic beat, then fills on top,
  "gives best results"). Placing a step makes no sound of its own, on purpose: off the beat it would send mixed signals.
- The bass has a Chord | Scale switch on the phone. Both play the five notes that fit the chord, so no pad is sour. Chord (the default)
  counts them from the chord's root; Scale lays them out as the bells do, from the bottom up, so pads hardly move and a tune can be
  played, with the chord's root glowing. Tried and turned down (Alex, 2026-12-26): the key's seven notes, fixed ("easy to hit some sour
  notes") or counted from each chord's root. A held bass pad sounds until the finger lifts;
  a second finger takes over, and lifting it slides back to the first, with no new attack (Alex's choice: more flavour).
- The kick ducks what hangs in the air (pads and choir almost to nothing, reverb and echoes, arp, lead) and nothing that is struck. Alex chose the
  deeper of the amounts he tried (2026-12-27). The numbers are `ducks` in `audio.js`.
- The lead (2026-12-26) sings one note at a time. Its XY surface is cut into zones the phone draws, laid out as the bells' pads are with the
  chord's root glowing, so a tune can be played (Alex's word): ten zones of the notes that fit the chord, or with its All notes switch ten of the
  whole seven-note scale (fifteen were too small to hit), from the key's minor root with the major root two zones up, both named, so a tune can be in either (Alex's
  word); no zone changes its note before the next song (Alex's word), and those that
  only pass through the chord sounding are dim. Left to right goes from plain to bright, or on Fuzz from
  steady to a strong vibrato. A second finger
  takes the held note along with no new attack, and lifting it slides back; on Fuzz
  each note is struck afresh instead, bright and hard, and holds its volume (Alex's word: falling away after the attack sounded bad). It is on the sixteenths like the rest (Alex's word), and a slide that
  crosses zones faster than that plays them all, on 32nds and 64ths in between. Synth (a supersaw, the one Alex loves) | Glass | Fuzz is its
  sound, `LEADS` in `audio.js`; a flute and a bowed string were tried and dropped, as "less good versions of the synth". It grows the
  choir's lantern lily for now: its own plant waits for Alex to like the sound.
- `/play?pulse` on a phone brings back the playing surface's beat pulse (off by default: it read as out of step).
- Keys on the screen: Q toggles the QR code, F toggles fullscreen.
- `.claude/launch.json` has a `sound-garden` preview entry for the desktop app.
- Debugging beat timing on a real phone: open `/play?debug` for a readout (beats in, beats passed to the dots,
  last hold in ms, clock offset), and start the server with `SG_DEBUG=1` to log each phone's clock pings.
  On 2026-12-12 Alex's iPhone once stopped getting beats (chord and dots frozen, taps still played) until a
  server restart. The likely cause, fixed 2026-12-22: only the first screen's beats reached phones, so a first
  screen that had died without closing (he was trying a TV that night) left them with none. That reproduces
  the symptoms, but it wasn't confirmed as that night's cause. If it recurs, get the `?debug` readout first.
- `SG_GARDENS=many npm start` is the public site: `/` sends each visitor to a new `/garden/<code>`, and phones join at
  `/play/<code>`. Without it there is one garden and no codes, as Alex plays at home. A garden is made by whoever arrives first and
  forgotten when it empties, so after a restart everyone meets again under the same code. Only the public site has limits
  (`LIMIT` in `server.js`; `SG_LIMITS='{"phones":2}'` changes them, for tests): 30 phones a garden, the fullest room `test/limits.test.mjs`
  plays, and enough others that one stranger can't fill the memory, take every place, or find a garden by trying codes.
  `JOIN_URL` and `HOST` do nothing there: phones are sent to the address the screen was opened at.
- Environment variables: `PORT` (8370), `HOST` (forces the IP in the QR code), `JOIN_URL` (puts a whole different URL in the QR code), `SG_LEAVE_GRACE_MS` (the 8 s leave grace) and `SG_HEARTBEAT_MS` (the 10 s connection check) (tests shorten both).
- After changing `server.js`, restart the server. Pages and game files only need a browser reload.
- Never point a test at the live server on 8370 when Alex may be playing: test phones join his game,
  and only one screen's beats reach phones. The test tools start their own server on a spare
  port (`tools/test-server.mjs`) unless given `URL=`, so the default is safe.
- To check that a change works, run `npm run e2e` and look at the screenshots it saves (`/tmp/sg-screen.png`, `/tmp/sg-phone.png`, `/tmp/sg-seq.png` for the drum sequencer, `/tmp/sg-rest.png`, `/tmp/sg-rest-phone.png` and `/tmp/sg-back.png` for a song change). A clean run prints `errors: none`, the `after` line shows the note count going up, the `sequencer` line shows the painted pattern and drums played, and the `song change` line shows how long the drum loop rested. Phones need the same Wi-Fi as the laptop, and real audio can only be judged by ear, so say what the test can't cover.

## Testing

Three tiers. CI (`.github/workflows/test.yml`, job `test`, the check merges wait on) runs the
first two on every PR and every push to main.

- **Unit, `npm test`** (Node's built-in runner, `test/*.test.mjs`, about 6 s). What the game promises:
  every tapped, held, arpeggiated, and ambient note is in key for the chord sounding, through every key,
  progression and tempo change, and each key change is led into by its V7sus4; a drum pattern plays on the
  grid's eighth notes, starts over with each chord, follows tempo changes, keeps the three-a-step cap, rests
  for a new song's first bars and comes back on beat 1, with the noise peaking exactly on the change, and ends when its player leaves; a tap lands on the
  first sixteenth at least 30 ms ahead; the per-step note caps; clock sync picks the
  fastest round trip; the server answers bad URLs with 400 and stays up, refuses paths outside public/,
  keeps a phone's slot through the leave grace, lets the newest socket win (old one closed with 4000),
  keeps renames, keeps two gardens on a public server from ever hearing each other, sends files whole and never stale, survives any message or header, drops dead connections, and gives phones the beats of a screen that's
  alive and sounding. Run it after every change while building.
- **Browser, `npm run e2e`** (Playwright driving Google Chrome). Run before a PR; CI runs it too, at home and with many gardens.
- **Measurement, `npm run beat-timing`**: not a pass/fail test. Run it after touching beat or clock code
  and compare with the numbers under "Beat timing" below.
- **Measurement, `npm run frame-timing`**: a full `?demo` room through a song change. It names the graphics card,
  then gives the frame times and how long before its moment each sound was scheduled (0 or less is late, and fails).
  Run it after touching anything the screen draws, with nothing else drawing on the machine.
  `CROWD=20` adds twenty players tapping fast (2026-12-24: 60 a second, least in hand 28 ms, nothing late; twelve of them for ten minutes, the same).
  On 2026-12-24, 1920x1080, Apple M1 Pro: 60 a second, least time in hand 76 ms, 8 to 9 ms a frame drawn
  flat out. Go by that last one: the card slows its clock when it can, so its time over a single frame reads up to 16 ms.
- **Measurement, `npm run mix`**: renders a pretend room through the real band and synths without speakers, and prints loudness,
  peak and the level in each frequency range, for the mix and each instrument alone (`SOLO=mix,-bass` leaves one out).
  `OUT=<folder>` saves WAVs, `URL=` measures another running version, and the top of the file lists the rest. Run it before and
  after touching `audio.js`. It says what is loud, never what is good: that is Alex's ear.
- **Looking, `node tools/shots.mjs`**: takes pictures of the screen at given moments, or close up on one kind of plant.
  `node tools/phone-shots.mjs <folder> [name]` does the same for the phone, with a pretend notch and no big screen running.

Rules for writing and using tests here:

1. Test what the game promises (in key, on time, phones keep their place), not how the code does it, so
   tidying never breaks a test. A test that pins an internal detail is a bad test.
2. Every bug fix starts with a test that fails on the bug, then passes with the fix.
3. Never weaken, skip, or delete a failing test to get green. If a test is wrong, say so in the PR and why.
4. Check a new test can fail: break the code it guards once, watch it go red, put the code back.
5. Green tests are not proof for what you see or hear. Drive the real thing for visual changes, and name
   sound and feel as Alex's call by ear.
6. Tests are deterministic: a seeded `rng` (as `test/band.test.mjs` does), mocked timers instead of
   sleeps where possible, their own ports, and every process they start is stopped.
7. Test our code and the seams where it meets the original game. Don't write tests for the internals of
   `public/game/` or `public/sdk/` beyond what the promises above need.
8. No new test dependencies without a reason in the PR. Node's runner and Playwright cover it.

## Layout

```
server.js            static files (compressed), one WebSocket hub at /ws, one garden or many, QR at /qr.svg, /info
public/screen.html   big screen: hosts the game in an iframe, QR overlay, click-to-start-sound
public/play.html     phone: draws the night meadow, hosts the see-through controller in an iframe over it, name bar, joins the hub
public/clock.js      server-clock sync (NTP-style pings) used by screen and phone
public/game/         the game (from vibenight, visuals rebuilt since)
  main.js            wires the SDK to band and garden
  shared.js          instrument list and the phone↔screen message shapes
  music.js           the chord progressions (written in D), transposing, the safe scale for each chord
  song.js            the song cycle: which key, progression and tempo play when, and all its knobs (SONG)
  band.js            timing: the 16th-note grid, snapping taps onto it, the backing bed
  audio.js           every sound, synthesized live with Web Audio (only the drum kits are samples), plus the mix chain
  kits.js            loads the sampled drum kits
  ambience.js        what the garden plays by itself: a tune for each song, said, repeated, answered and rested, over soft percussion; steps back when people play
  garden.js          what grows, when and for how long; draws no plants, so tests run it in Node
  words.js           the words on the screen: chord, beat, who is playing
  world/             the 3D picture of the garden (three.js, WebGL2), made of shaders and shapes built at load
    view.js          puts it together: quality, camera, and turning the garden's state into numbers each frame
    common.js        where a place in the meadow is in the world; the night air, wind and light every shader shares
    sky.js land.js grass.js plants.js sparks.js comets.js birds.js   the parts of the scene (a comet is a note's light, flying)
    plants/          one file for each kind of plant (its shape, its two shaders, and how tall and bright it is), and kit.js, what they share
    foreground.js    a few dark blades close to the eye
    steady.js        draws smaller when the machine can't keep up
    pace.js          how often it draws: about 60 a second, 30 while nobody is playing
    lightmap.js      what glows and what is shaded, seen from above; grass, ground and mist read it
    limits.js        how much there is room for; test/limits.test.mjs plays rooms of thirty against it
    post.js          mist, bloom, and the final grade
  controller.html    the phone interface (picker, pads, sequencer, XY surfaces); plants are SVG, light under fingers is one canvas (`fx`)
  demo.js            ?demo pretend band
public/vendor/three/ three.js, unmodified, with its MIT licence (VERSION.txt says which)
public/kits/         the sampled drum kits, made by tools/kits.mjs: one file of sounds and a list of them
public/sdk/          vibenight SDK files the game imports from /sdk/ (vendored from 2fcd3da, unchanged)
test/                unit tests (npm test)
tools/mac-app/       makes the Mac app that starts and stops the server (build.sh, main.applescript, garden.sh, icon.svg)
tools/test-server.mjs  starts server.js on a spare port, for tests and tools
tools/e2e.mjs        headless smoke test
tools/beat-timing.mjs  phone beat dots vs the sound, in ms (SKEW= and JITTER= for hard cases)
tools/frame-timing.mjs frame times and whether sounds are scheduled in time, under a full room
tools/kits.mjs       makes and mixes the sampled drum kits
tools/mix.mjs        how loud each instrument is, and where, from a rendered room
tools/shots.mjs      pictures of the big screen, for judging how it looks
tools/phone-shots.mjs  the same for the phone: every instrument and mode, touched, joining, resting, on its side
```

How the pieces connect: the game and controller still speak the vibenight
`postMessage` protocol to their parent page, as they did inside the party
engine. `screen.html` and `play.html` stand in for the engine and relay over the
WebSocket. Phone input goes to every screen of its garden. Messages from the game to phones
are forwarded from one screen in each garden only, so two screens don't double them: the first
that connected, unless another's sound is on and its isn't, or it goes silent
(`voice` in `server.js`). Phone ids are kept in localStorage and are a secret between phone and server (screens get a hash, `publicId`), and a dropped phone
keeps its slot and colour for 8 s. Its drum loop stops when it leaves, but the screen keeps it for 20 minutes for its return
(`loops` in `main.js`; a screen reload forgets it). It stays silent while they are away, on purpose: it leaves room for others (Alex, 2026-12-25).

Dead connections: a phone or TV that loses power or Wi-Fi never closes its
socket. The server pings every socket each 10 s and drops one that misses two;
the pages reconnect when a clock ping goes 5 s unanswered (`clock.js`).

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

- On the phone, `play.html` owns the safe area (`--t --r --b --l`) and the controller reads it from there, because `env()` can't
  be relied on inside a frame. On its side an iPhone reports the camera's margin at both ends, so `play.html` works out which end the
  camera is at (`data-camera`) and gives the other end back; `window.orientation` tells it. The controller also sets `data-view` (`up` or `down`) on the page around it to tilt the scene.
  `play.html` sets `--who`, the width of the name, and pauses the controller's drifting animations when the phone rests.
  None of this goes through `postMessage`, whose protocol is unchanged.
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
- The music is scheduled on the thread that draws. Everything the 3D picture needs is made in `createView` or
  `warm()` before it is shown; adding a light, a shader define or a new shape later would stall a frame and make
  notes late. A note may only write numbers into buffers that exist.

## Open threads

- Showing it on a TV (tried 2026-12-12 on Alex's bedroom Vizio): casting the
  screen page with `catt cast_site` shows the garden and draws every note, but
  plays no sound. The TV loads the page itself, and its browser blocks audio
  without a click. The TV-control plumbing (waking the TV, catt, its address)
  is on the exocortex vault's wiki page `wiki/agent/vizio-tv-control.md`. What
  works instead: the screen page in a Mac browser, shown on the TV over AirPlay
  or HDMI. Or, unbuilt: cast the picture and play the sound from a Mac tab, which
  needs one shared beat clock from the server so the two stay in step.

## The public site

On Railway since 2026-12-25 (Alex's call): project `sound-garden-trial`, service `garden`, https://garden-production-c756a59c.up.railway.app.
It deploys `main`, so a merge is a release, and everyone playing drops for a few seconds while it swaps.

- Its settings live on the service, not in the repo (Railway is retiring settings files): `SG_GARDENS=many`, `PORT=8080`, health check
  `/info`. **One replica, always:** gardens live in the server's memory, and a second copy would split them.
- Which version is live: `/info` names the commit. Check that, not that the page loads.
- From Alex's Mac a tap takes about 77 ms to reach the screen (1 ms at home), because his connection enters Railway in Denver. He
  tried it and it felt fine: "not much additional latency if anything".
- Before the address is shared widely, ask the original makers (see below). That is Alex's to send.

## Origin and license

The game was written by qemqemqem as a piece for vibenight
(github.com/qemqemqem/vibenight, copied 2026-12-12: `public/game/` from commit
608cdce, the piece's last commit, and `public/sdk/` from 2fcd3da, the repo's head). The original metadata is in `ORIGIN-vibe.yaml`. vibenight has no
license file. Alex made this repo public on 2026-12-22; the original makers know he has been
building on it. Don't add a license here: the original code isn't ours to license. The README lists every change made to the original files. Keep that list
current when you touch `public/game/` or `public/sdk/`.

## How work happens

Carried over from Alex's Potato project on 2026-12-13, replacing GNADD (too granular, too rigid),
and cut down to fit a small toy.

### The captain and the crew

This outranks every rule below. Alex wrote it for Potato on 2026-12-01; it is kept as written:

> I am the captain. I steer the ship, but my thinking is at high altitude. You are my crew. If the bosun or a deckhand discovers something important while working, or has a question I would want to bring my judgment to, then yes, I want to be consulted. I want to be able to trust my crew to use good judgment and to be smart under ambiguity, and for them to deserve that trust and earn it every day: to keep good work hygiene, to leave things better than they found them, and to be invested in the collective goal of the endeavor. I do not want to micromanage them. Nor do I want my crew to come to me with small things I wouldn't care about, because that is annoying and pulls me away from the high-altitude things I need to think about as captain.
>
> A good crew member is not just clever, decisive, and capable. They also hold a good model of the captain, so they can tell what the captain would want to be consulted on or told about, and what he would not. Trying to codify when to consult into a set of rules is doomed to fall short. Take notes, yes. Learn from reprimands and praise, absolutely. Find ways to bring future instantiations of you, with fresh context, into that reality. But do not trap yourself in a prison of rules. Accumulate wisdom, not rules, so you stay agile under uncertainty. In engineering and design everything is a tradeoff, and an ecosystem of tradeoffs will not flatten into a clean ruleset.

Here, Alex's kind of question is about the feel: how it sounds, how it looks, how joining and playing
feel to a room of non-musicians. He judges it by playing it, by ear and on his phone.

### Starting a session

Orient from the record: the top of this file (the feel is the point), `git log --oneline -20`,
`gh pr list`, and `gh issue list` (a `needs-alex` issue with a new answer from Alex is a ruling; act
on it first).

### The loop

- **No upfront backlog.** Work from what Alex asks and from what the feel needs. Issues are for
  discovered work and for Alex's ideas, not a plan.
- **One slice, one branch, one PR.** A slice can close several issues (`Fixes #N` for each) or none.
  The PR body says what changed and why, lists each judgment call with its reason, and shows how it was
  verified (the e2e screenshots for anything visible). Squash-merge into its base (main, or the
  experiment branch it belongs to) once CI is green and the review is clean, and delete the branch.
  Agents merge; Alex doesn't need to.
- **Verify in the running thing,** as "Run and check" and "Testing" above describe, and say what
  only Alex's ear or phone can judge.
- **Review with a fresh agent, sized to the risk.** The agent that built a change never reviews it. A
  reviewer with no build context reads the diff and the code it leans on, runs the tests, drives the
  flow the change touches, and goes looking for where it fails, not for the first green check. The
  builder fixes each finding in the same PR or answers it with a reason. After about three rounds,
  small nits: fix and merge. Docs, comments, and instructions skip the review; config counts as code.
- **Leave it better than you found it.** A nit, missed edge, or stale line in the PR's own change is
  fixed in that PR, not filed as a follow-up. A small related open issue in the code being touched can
  be fixed and closed by the same PR.
- **Split work by context, not by role.** One agent carries a slice from code to tests to its own
  check. A second agent earns its cost when it needs none of that context (a review) or the work is
  truly separate. Builder and reviewer subagents run on Opus.

### Experiments

Sound Garden is a sandbox, not a straight road, so work runs on two tracks. Decided with Alex on
2026-12-13.

- **Main is the version that always works for a room.** When Alex has people over, he plays main and
  it's good. Everything merged there meets the full loop above.
- **A small variation goes on main behind a URL switch,** the way `?demo` and `?clear=` work
  (`?mood=night`, `?drums=nearest`). Off unless asked for, so main's default feel doesn't change, and
  Alex can flip between versions mid-session and compare by ear. List each switch under "Run and check".
  Remove a switch once a version wins, or once it goes stale.
- **A bigger direction gets a long-lived branch,** `exp/<name>` (`exp/seasons`, `exp/conductor`). It's
  that direction's own main: work lands in it through PRs that target it, under the same loop (CI runs
  on every PR whatever its base). It never has to be finished, and two directions never touch each
  other. Merge main into it now and then so it doesn't drift far, and never delete one without Alex.
- **Graduating is a deliberate step, and Alex's call.** When a piece of an experiment proves itself,
  bring that piece to main as an ordinary PR off main: never a wholesale squash of the experiment
  branch. The experiment can keep going after.
- **A different toy** (an ocean instead of a garden) starts as an `exp/` branch too, and moves to its
  own folder or repo only if it grows into its own game. Publishing it is Alex's
  call (see "Origin and license").
- **Running several at once:** one git worktree per branch, each on its own port
  (`PORT=8371 npm start`), each with its own QR code. Keep 8370 for whatever Alex is playing. Each
  experiment gets its own Claude session in its own worktree, so parallel directions run in parallel.
  If they're hosted on Railway, each branch can get its own environment and URL.

### Deciding without Alex

- **Local and reversible** (naming, code shape, a tuning value he can undo): decide, and note it in
  the PR body.
- **Alex's kind of question** (the feel, something he'd notice and have a taste about, something hard
  to undo, anything touching the vibenight license): don't decide. Ask him, or when he's away open an
  issue labeled `needs-alex` that reads in one glance: what's at stake, the options, a recommendation.
  Carry on with work that doesn't depend on it.
- **Stale text goes with the change.** A PR updates every line it makes stale (this file, the README's
  list of changes to the original game, comments, tests).
- **Off-path work gets an issue** so it outlives the session: a bug already on main in code the PR
  doesn't touch, or something for Alex. Never a "follow-ups from PR N" issue.
- **State lives in git and GitHub.** No status, progress, or task files in the repo.
