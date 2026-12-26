// How often the picture is drawn. A display asks for a frame at every refresh, 60 to 240 times a second; the picture
// answers about 60 of those, and about 30 while nobody is playing, when next to nothing moves quickly. It takes every
// refresh, or every second, or third, never an uneven mix, which would look like stumbling: so a 75 Hz display gets
// 75, and a 144 Hz one 72. Every frame not drawn is heat, fan and battery saved. The first touch is back at full pace.
const FULL = 1 / 60, RESTING = 0.034;      // seconds a picture should stay up

export function createPace() {
  let every = 1 / 60, called = 0, passed = 0;
  /** Asked at each refresh, at `now` seconds: is this one to be drawn? */
  return (now, quiet = false) => {
    every += (Math.min(0.05, now - called) - every) * 0.02;
    called = now;
    if (++passed < (quiet ? Math.round(RESTING / every) : Math.floor(FULL * 1.05 / every))) return false;
    passed = 0;
    return true;
  };
}
