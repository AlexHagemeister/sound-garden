// Keeps the picture smooth on a machine that can't draw it at full size: if frames stay slow for a few seconds, it
// is drawn a step smaller. If that doesn't make them faster, the size wasn't what held it up (a 30 Hz television,
// say), so the size goes back and stays. After a while of smooth frames it tries a step larger: whatever else was
// using the machine may have stopped.
const LOOK = 4, SLOW = 0.022, STEP = 0.82, LEAST = 0.55, AGAIN = 60;     // seconds watched at a time, a slow frame, how much smaller, the smallest, seconds before trying larger

export function createSteady() {
  let scale = 1, gaps = [], since = null, last = null, was = null, done = false, fine = 0, wait = AGAIN;
  /** One frame was drawn, at `now` seconds. Returns how big to draw: 1 is full size. */
  return now => {
    const gap = last == null ? 0 : now - last;
    last = now;
    if (done) return scale;
    if (since == null || gap > 0.25) { since = now; gaps = []; return scale; }       // just begun, or the page was hidden: look afresh
    gaps.push(gap);
    if (now - since < LOOK) return scale;
    const half = gaps.sort((a, b) => a - b)[gaps.length >> 1];
    since = null;                                            // (and the first moment after a change isn't counted)
    if (was != null && half > was * 0.92) { scale /= STEP; done = true; return scale; }
    was = null;
    if (half > SLOW) {
      if (fine === -1) wait *= 3;                            // the larger size was too much after all
      fine = 0;
      if (scale * STEP >= LEAST) { was = half; scale *= STEP; }
    } else {
      fine = Math.max(0, fine) + LOOK;
      if (scale < 0.999 && fine >= wait) { scale = Math.min(1, scale / STEP); fine = -1; }
    }
    return scale;
  };
}
