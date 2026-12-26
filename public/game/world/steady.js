// Keeps the picture smooth on a machine that can't draw it at full size: if frames stay slow for a few seconds, it
// is drawn a step smaller, and smaller again, until they are smooth. (A display shows a frame at its next refresh, so
// one step can make each frame cheaper and still change nothing you could measure.) If no size helps, size wasn't what
// held it up (a 30 Hz television, say): it goes back, and doesn't try again for a while, then a longer while.
// After a minute of smooth frames it tries a step larger: whatever else was using the machine may have stopped.
const LOOK = 4, GLANCE = 2, SLOW = 0.0215, STEP = 0.82, LEAST = 0.55;     // seconds watched, and while trying sizes; a slow frame; how much smaller; the smallest
const LARGER = 60, REST = 120, LONGEST = 3600;                            // seconds before trying larger, and smaller again after it didn't help

export function createSteady() {
  let scale = 1, count = 0, since = null, last = null;
  let down = null;                       // trying smaller sizes: { from: the size it began at, slow: how slow that was }
  let resting = false;
  let up = false;                        // trying a larger one
  let fine = 0, larger = LARGER, rest = REST, notBefore = 0;
  /** One frame was drawn, at `now` seconds; `quiet` if it is drawing half as often on purpose. Returns how big to draw: 1 is full size. */
  return (now, quiet = false) => {
    if (quiet !== resting) { resting = quiet; since = null; }
    const gap = last == null ? 0 : now - last;
    last = now;
    if (since == null || gap > 0.25) { since = now; count = 0; return scale; }       // just begun, just changed, or the page was hidden: look afresh
    count++;
    const watched = now - since;
    if (watched < (down ? GLANCE : LOOK)) return scale;
    const each = watched / count, slow = each > SLOW * (quiet ? 2 : 1);
    since = null;
    if (up && !quiet) {                  // one made while quiet is judged when it matters, at full pace
      up = false;
      if (slow) { scale *= STEP; larger = Math.min(LONGEST, larger * 3); fine = 0; return scale; }      // too much after all
    }
    if (down) {
      if (!slow) { down = null; rest = REST; }
      else if (scale * STEP >= LEAST) scale *= STEP;
      else {
        if (each > down.slow * 0.85) { scale = down.from; notBefore = now + rest; rest = Math.min(LONGEST, rest * 3); }
        down = null;
      }
    } else if (slow) {
      fine = 0;
      if (now >= notBefore && scale * STEP >= LEAST) { down = { from: scale, slow: each }; scale *= STEP; }
    } else {
      fine += LOOK;
      if (scale < 0.999 && fine >= larger) { scale = Math.min(1, scale / STEP); up = true; fine = 0; }
    }
    return scale;
  };
}
