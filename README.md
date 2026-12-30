# 🌱 Sound Garden

Every phone is an instrument. Pads, bass, bells, plucks, drums, choir, arps and a lead,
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

**On a Mac, without the terminal:** `npm run mac-app` once makes a *Sound Garden* app in your Applications folder (the one
in your home folder). Open it and the garden opens in your browser; quit it and the server stops.

Keys on the screen: **Q** hides or shows the QR, **F** toggles fullscreen.
`http://localhost:8370/?demo` adds eight pretend players jamming, for testing
without phones.

`npm test` runs the unit tests. `npm run e2e` is a headless smoke test: a screen and two
phones join and play, using your installed Chrome, on a server it starts itself. CI runs both
on every pull request.

Tap your name at the top of the phone to change what the big screen shows.
A phone that reloads or drops out for a few seconds keeps its colour and plants.

Settings (environment variables): `PORT` (default 8370), `HOST` to force the IP
in the QR code if it picks the wrong network interface, `JOIN_URL` to put a
whole different URL in the QR (a tunnel, say).

**On a public server:** set `SG_GARDENS=many`. Everyone who opens the site gets a garden of their own at
`/garden/<code>`, and its QR code brings phones to that garden (up to 30 in each). Open the same address on a second
screen to show the same garden. Reload it and your garden is still yours; open the bare site again for a new one. It needs https
and WebSockets, and one server only: the gardens live in its memory. `HOST` and `JOIN_URL` aren't used there.

## How it turns into songs

Left alone, a jam on one loop gets old. So every three minutes or so the garden moves on to a
new song, and three things change together on its first beat:

- **Key.** It walks the circle of fifths: D, G, C, F, B♭ and on through all twelve. Neighbours on
  the circle share most of their notes, so each move feels related to the last.
- **Chord progression.** Five take turns, each with its own mood:
  - **Drift:** wistful, wandering (the original)
  - **Sky:** bright, floating
  - **Lament:** hypnotic, with a falling bass
  - **Dorian:** warm minor, hopeful
  - **Pendulum:** minimal, rocking
- **Tempo.** It climbs, then drops: 90, 110, 130, then 80, 100, 120, 140, and round again.

With 12 keys, 5 progressions and 7 tempos, each stepping round its own circle, it takes 420 songs
(more than 22 hours) before the same combination comes back. An evening starts like this:

| Song | Key | Progression | Tempo |
|---|---|---|---|
| 1 | D minor | Drift | 90 |
| 2 | G Lydian | Sky | 110 |
| 3 | C minor | Lament | 130 |
| 4 | F Dorian | Dorian | 80 |
| 5 | B♭ minor | Pendulum | 100 |

**Why the changes don't jar.** The last chord of every song belongs to the next song's key and
pulls towards it, so the new key sounds like an arrival. A soft noise swells over the last four
bars and washes out as the new song begins. Drum loops rest for four bars while the new chords
settle, then come back on beat 1. On screen, the old meadow fades and a new one sprouts.

**Why nobody plays a wrong note.** Each chord has its own five-note scale, and every pad lands on
it. When the chord or key changes, everyone's pads move with it, and taps snap to the beat.

**Try your own rules** from the big screen's address:

- `/?clear=60` makes songs about a minute long.
- `/?progressions=sky,lament` plays only those two.
- `/?keyEvery=0` stays in one key.
- `/?tempoOrder=random` picks each tempo at random.

The rest of the settings are at the top of `public/game/song.js`.

## How it fits together

```
server.js              static files + one WebSocket hub, QR code at /qr.svg
public/screen.html     the big screen: hosts the game in a frame, shows the QR
public/play.html       the phone: hosts the controller in a frame, joins the hub
public/clock.js        syncs each page's clock with the server's (for beat timing)
public/game/           the game itself (from vibenight, with the visuals rebuilt; see below)
public/vendor/three/   three.js, which draws the 3D picture, with its licence
public/sdk/            the vibenight SDK files the game and controller import
test/                  unit tests (npm test)
tools/test-server.mjs  starts the server on a spare port for tests
tools/e2e.mjs          headless smoke test (npm run e2e)
tools/shots.mjs        pictures of the big screen, and tools/phone-shots.mjs of the phone
tools/frame-timing.mjs does drawing ever make the music late? (npm run frame-timing)
tools/beat-timing.mjs  measures phone beat dots against the sound (npm run beat-timing)
tools/mix.mjs         measures the loudness and balance of the sound (npm run mix)
```

The game and its controller talk to their host pages with `postMessage`, the
way they did inside the party engine. `screen.html` and `play.html` play the
engine's part and relay over the WebSocket. Sound only ever plays on the big
screen.

The music lives in `public/game/`: `shared.js` (instruments), `music.js`
(the chord progressions, scales), `song.js` (the song cycle: which tempo, key and
progression play when, and every knob for it), `band.js` (timing and the groove), `audio.js` (the synths),
`garden.js` (what grows and when), `world/` (the 3D picture of it), `controller.html` (the phone interface).

## Where it came from

Sound Garden was written by **qemqemqem** as a piece for
[vibenight](https://github.com/qemqemqem/vibenight). `public/game/` was copied
from commit `608cdce` (the piece's last commit) and `public/sdk/` from `2fcd3da`
(the repo's head then); the SDK changed a lot between the two. The original piece metadata is in `ORIGIN-vibe.yaml`. The vibenight
repo has no license file, so this one doesn't either: ask before reusing the code.

Changes from the original:

- New standalone server and host pages in place of the party engine.
- `game/main.js`: a click or keypress on the screen starts the audio, and each
  beat sent to the phones says when it will sound (`at`), so their beat dots light
  on time instead of early. Each beat also says whether the sound is on (`live`).
- Drum sequencer: a Loop | Fill switch on the drums. They open on Loop, and the hints lead to playing a Fill over it. Loop
  is a two-bar loop of eighth notes, nine drums with kick and snare at the
  bottom; each step is a button with a gap round it, and the gaps between steps take touches too; tap or drag to paint. The screen plays each player's pattern on its own
  grid (`game/band.js` `seqSet`/`seqClear`/`pattern`), so it's exactly in time and
  follows tempo changes; it keeps playing on another instrument and stops when the
  player leaves, but `game/main.js` keeps it for 20 minutes, so a phone that locked gets it back. Three drums a step at most, like taps, and the same drum from two
  players' loops sounds once. Plants grow on edits and on each bar's first hit, not
  every hit, and a loop doesn't change the player's label on the screen.
  `game/main.js` relays the `seq` and `pat` messages and adds `bar` to beats for
  the phone's playhead.
- `game/main.js`: an error while drawing one frame is logged and the next frame
  still draws (it used to freeze the picture for good). If there can be no picture, the music, the words and the
  joining go on, and a line on the screen says so.
- `game/controller.html`: redrawn as a window onto the big screen's meadow. `play.html` draws the night behind it
  (sky, moon, aurora, hills, lake, grass: built once, then moved only by the compositor) and tilts it up for the open-air
  instruments and down for the ones you tap. Each instrument is drawn as the plant it grows, each pad is a dim flower
  that floods with light under a finger, a held finger glows and leaves a trail, and every touch sends a seed of light up
  the phone. One canvas draws the light, only while something is alive. Its messages are the original's, with a few added (`game/shared.js` lists them).
  The countdown after a song change shows on every instrument, not only the sequencer.
  Song, chords and beat dots are one quiet line beside the name, and an instrument's hint fades after four touches and stays away until the page is opened afresh.
  Clear in the sequencer turns into Undo for 5 s. The night drifts slowly and comes to rest 6 s after the last touch,
  and then only the beat dots move. A phone that hears no beat for 5 s says it is waiting for the big screen.
  A small light on Drums means your loop is playing, whatever you play now, and a step that is full says so.
- `game/shared.js`: the tips say what to do ("tap or slide"), and the drums' names what they
  really grow (puffballs, stars and grass).
- `game/controller.html`: the playing surface (pads and hold-and-drag alike)
  can pulse softly in the player's colour on each beat, stronger on beat 1, and
  stays still while the screen's sound is off. Off by default, since it never
  felt in step with the sound; `/play?pulse` on the phone turns it on
  (`play.html` passes it to the controller).
- `game/garden.js`: `renamePlayer()`, so name changes show on screen. When a new
  song starts (every 3 minutes, see below) the garden fades out and starts over
  from its first meadow, so a long session never turns into a mess.
  Players' plants stay about 10 seconds once grown or let go (the drums' 5), then fade away
  over 4, so new notes always show; only the ambient meadow piles up
  (to 80 plants, then the oldest fold away).
- The bass. `game/audio.js`: a clean sub with driven mids above it, in place of a sine and a quiet filtered saw. The sub has its own
  compressor and skips the main one, dips on the kick, and the bed's hum steps back while a bass plays. `game/music.js`: its lowest pad is
  now E1 to D♯2, and notes above that range get a sub an octave down. `game/band.js`: taps land on sixteenths, not eighths, and a held pad
  sounds until it is let go, and slides back to an earlier pad still held (`game/controller.html` says when). A Chord | Scale switch on the phone
  lays the same five notes out from the chord's root, or as the bells do, so that pads hardly move, with the chord's root lit.
- `game/audio.js`: the pad people hold is much richer (`richPad`): three saws a note spread across the room, an octave over and a warm one under, breath,
  a halo in the reverb, and filters that open slowly and drift; past six held at once, the plain pad. The kick ducks what hangs in the air, deeply:
  pads and choir, the reverb and echoes, arp and lead. The mix also has a little more treble and less low end in the reverb.
- The garden's own music. The original picked each note by chance. Now (`game/ambience.js`) each song has a short tune: said, repeated over
  the next chord, answered by another voice, then a rest, over a soft shaker and click, one pattern a song, with no kick or toms. While people play it leaves the tune to them.
  A new instrument, the lead: one sustained note at a time on zones, laid out like the bells or with every note of the scale, with three sounds to choose from,
  each several layers deep, with echoes and an ensemble of its own.
  Bells, pluck and arp are quieter with more reverb and echo, and so is the noise between songs.
- Wind and note light. Every half minute or so a slow swell of air crosses the meadow, leaning grass and plants
  a little and carrying pollen (`?wind=<0 to 2>`, read in `game/main.js`), and a note's colour lights the ground and
  grass where it lands. `game/garden.js` says when; `game/world/` draws it.
- The song cycle (new `game/song.js`). The original
  plays one 8-chord loop in D minor at 90 bpm forever. Now each new song
  (every 3 minutes, `?clear=<seconds>`) changes three things on its first beat and
  holds them to its end: the key walks down the circle of fifths, the progression
  takes turns among five
  (`game/music.js`: the original Drift plus Sky, Lament, Dorian and Pendulum,
  every one ending on the chord that leads into the next key), and the tempo steps
  round 80–140. `game/band.js` reads chords and tempo from the song instead
  of fixed values and keeps its grid in step across tempo changes; `game/audio.js`
  gained `setTempo()` for the delay and bass lengths; `game/shared.js` no longer
  holds the tempo or key; `game/main.js` builds the song from the URL. The
  progression's name shows in the screen's corner and, via the beat message
  (`prog`), on each phone's music line (`game/controller.html`).
- Breath, the transition between songs. For a new song's first 4 bars the drum loops
  rest, so its chords and tempo can settle, then they come back on beat 1; live drum
  taps still play. `game/song.js` holds the setting (`TRANSITION`, `?breath=<bars>`,
  `?transition=none`) and `game/band.js` rests the loops and puts the bars left on each
  beat (`rest`), which `game/main.js` passes on to the phones (`game/shared.js` lists it). In `game/garden.js` the new meadow sprouts plant by plant during the
  rest while a ring fills round the moon, and light rolls across the meadow when the
  drums return. The phone's sequencer (`game/controller.html`) dims and counts down.
  A soft noise rises over the old song's last 8 bars, peaks on the new song's first
  beat (when the drums return, for the change that lands with them) and washes out during the rest (`sweep()` in `game/audio.js`, timed by
  `game/band.js`; `?rise=<bars>`, `?riseLevel=<0 to 2>`). With it, one of five changes comes over the whole band, shuffled (`CHANGES` in `game/song.js`,
  `change()` in `game/audio.js`): only the noise, a dive under water, the low end lifting away, a wash of reverb and echo, or a run of bells.
  The `?demo` drummer now plays a painted loop instead of taps, so it rests too.
- Each song has another drum kit, shuffled: samples of six classic drum machines (`game/kits.js`, made by `tools/kits.mjs`),
  or the original's synthesized drums. `game/band.js` picks, `drum()` in `game/audio.js` plays; `?kit=<name>` holds one.
- The 3D garden. `game/garden.js` no longer draws plants: it keeps what grows, when and for how
  long, and the words on top. The new `game/world/` draws it all as a 3D meadow with three.js (vendored in
  `public/vendor/three/`, MIT licence): the original's flat ground, grass, hills, sky, aurora and plants are
  replaced by a lit scene of the same things (`?dim=<0 to 0.8>` sets how far the plants sink into the night). `game/main.js` adds the canvas it draws on and
  `?quality=high|low`, and `game/index.html` says where three.js is. It is drawn about 60 times a second, and about 30 while nobody plays. A note's light flies on from its plant to
  the aurora or the old tree, where it opens a few small flowers of light, a chord change rolls over the land, and a song ends with the meadow going up as
  light. A new plant takes the roomiest of a few places anywhere in the field, whoever plays it (now and then one comes right up close, three at most), and a lane of open grass is left
  down to the lake; the meadow's own plants fold away where a player's stand. It arrives in light that climbs its stem
  and runs out through the grass, with motes of its colour winding up round it. A tall flower comes now and then with smaller ones between, and someone's first
  plant, or the first after a pause or on a new instrument, carries their name for a moment. The words are drawn by the new `game/words.js`.
- It runs until you stop it, with no 90-second timer. The sky still warms from
  night to pre-dawn over the first 90 seconds, then stays.
