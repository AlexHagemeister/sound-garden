// How often the picture is drawn. A display asks for a frame at every refresh, 60 to 180 times a second; the picture
// answers about 60 of those, which is all anyone can see here, and about 30 while nobody is playing, when nothing in it
// moves quickly. Every frame not drawn is heat, fan and battery saved. The first touch is back at full pace at once.
const FULL = 0.0175, RESTING = 0.0355;      // the longest a frame may stay up, in seconds: a sixtieth and a thirtieth, and a little

export function createPace() {
  let every = 1 / 60, called = 0, passed = 0;
  /** Asked at each refresh, at `now` seconds: is this one to be drawn? */
  return (now, quiet = false) => {
    every += (Math.min(0.05, now - called) - every) * 0.02;
    called = now;
    if (++passed < Math.floor((quiet ? RESTING : FULL) / every)) return false;
    passed = 0;
    return true;
  };
}
