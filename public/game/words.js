// The words over the picture: who is playing what at the left, and small in the right corner the chord, the song and the beat.
import { INST } from './shared.js';

const SERIF = 'ui-serif, "New York", "Iowan Old Style", Georgia, serif', SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const MOST = 16;                // rows in the player list

export function createWords(ctx) {
  // a soft dark breath behind each word keeps it readable over the aurora and the moon's glow
  function say(text, x, y, font, colour, alpha, blur, spacing = '0px') {
    ctx.font = font; ctx.fillStyle = colour; ctx.globalAlpha = alpha; ctx.letterSpacing = spacing;
    ctx.shadowColor = 'rgba(4, 8, 24, 0.75)'; ctx.shadowBlur = blur;
    ctx.fillText(text, x, y);
    const w = ctx.measureText(text).width;
    ctx.shadowBlur = 0;
    return w;
  }
  return function words(Wd, Hd, now, { chord, about, beat, pulse, players, where, trouble }) {
    const u = Hd / 1080, px = n => `${Math.round(n * u * 10) / 10}px`;
    ctx.textBaseline = 'alphabetic';
    const soft = 14 * u * (ctx.getTransform().a || 1);
    // the chord, the song and the beat, small and quiet in the corner: there to be found, never in the garden's way
    const edge = Wd - 44 * u;
    if (chord) {
      // the serif has no flat or sharp of its own, so those are set smaller, raised and close
      const parts = chord.split(/([♭♯])/).filter(Boolean).map(t => ({ t, sign: /[♭♯]/.test(t), font: /[♭♯]/.test(t) ? `400 ${px(19)} ${SANS}` : `400 ${px(26)} ${SERIF}` }));
      ctx.textAlign = 'left'; ctx.letterSpacing = '0px';
      for (const p of parts) {
        ctx.font = p.font;
        const m = ctx.measureText(p.t);
        p.back = p.sign ? m.actualBoundingBoxLeft : 0;                          // where its ink starts, so the gaps can be ours
        p.w = p.sign ? m.actualBoundingBoxLeft + m.actualBoundingBoxRight + 2.6 * u : m.width;
      }
      let x = edge - parts.reduce((n, p) => n + p.w, 0);
      // the four beats: a thread of light with the sounding one on it
      for (let i = 0; i < 4; i++) {
        const on = i === beat;
        ctx.globalAlpha = on ? 0.50 + 0.30 * pulse : 0.28;
        ctx.fillStyle = on ? '#ffffff' : '#c3cff5';
        ctx.beginPath();
        ctx.arc(x - (22 + (3 - i) * 15) * u, 47 * u, (on ? 2.6 + 0.9 * pulse : 1.9) * u, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const p of parts) { say(p.t, x + p.back + (p.sign ? 0.8 * u : 0), (p.sign ? 50 : 55) * u, p.font, '#f4f6ff', 0.74, soft); x += p.w; }
    }
    ctx.textAlign = 'right';
    say(about, edge, 80 * u, `500 ${px(15)} ${SANS}`, '#dde5fc', 0.52, soft, px(0.3));
    ctx.textAlign = 'left';
    if (trouble) say('This machine can\'t draw all of the picture. Another browser may do better.', 44 * u, Hd - 40 * u, `500 ${px(17)} ${SANS}`, '#d5defa', 0.7, soft);
    const list = [...players.values()];
    if (!list.length) {
      say('Sound Garden', 44 * u, 82 * u, `400 ${px(46)} ${SERIF}`, '#f4f6ff', 0.95, soft);
      say('Scan the code, pick an instrument, and play', 46 * u, 116 * u, `500 ${px(19)} ${SANS}`, '#d5defa', 0.70 + 0.12 * Math.sin(now * 1.2), soft);
    }
    let y = 62 * u;
    if (list.length) {                              // a little more night behind the list
      const h = (90 + 34 * Math.min(MOST, list.length)) * u, g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, 'rgba(4, 8, 24, 0.50)'); g.addColorStop(0.5, 'rgba(4, 8, 24, 0.30)'); g.addColorStop(1, 'rgba(4, 8, 24, 0)');
      ctx.save(); ctx.scale(430 * u, h * 1.25); ctx.fillStyle = g; ctx.globalAlpha = 1; ctx.fillRect(0, 0, 1, 1); ctx.restore();
    }
    for (const pl of list.slice(0, MOST)) {
      const lit = Math.exp(-Math.max(0, now - (pl.played ?? -1e3)) * 2.2);       // the row brightens as its player plays
      ctx.fillStyle = pl.color;
      ctx.globalAlpha = 0.80 + 0.20 * lit;
      ctx.shadowColor = pl.color; ctx.shadowBlur = soft * (0.5 + 1.6 * lit);
      ctx.beginPath(); ctx.arc(50 * u, y - 7 * u, (5 + 2.2 * lit) * u, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      const w = say(pl.name.slice(0, 16), 72 * u, y, `600 ${px(20)} ${SANS}`, '#f4f6ff', 0.82 + 0.18 * lit, soft);
      const inst = INST[pl.inst];
      if (inst) say(inst.name, 72 * u + w + 11 * u, y, `400 italic ${px(20)} ${SERIF}`, '#d5defa', 0.62 + 0.3 * lit, soft);
      y += 34 * u;
    }
    if (list.length > MOST) say(`and ${list.length - MOST} more`, 72 * u, y, `400 italic ${px(20)} ${SERIF}`, '#d5defa', 0.62, soft);
    // whose plant is this? the name stands over it while it opens, then lets go
    ctx.textAlign = 'center';
    for (const pl of list) {
      const t = pl.tag ? now - pl.tag.at : 99, spot = t < 3.6 && where?.(pl.tag.p);
      if (!spot) continue;
      const a = Math.min(1, Math.max(0, t - 0.25) / 0.5) * Math.min(1, (3.6 - t) / 1.4);
      say(pl.name.slice(0, 16), Math.min(Wd * 0.95, Math.max(Wd * 0.05, spot[0] * Wd)), Math.max(190 * u, spot[1] * Hd - (16 + 8 * a) * u), `400 italic ${px(30)} ${SERIF}`, '#ffffff', 0.92 * a, soft);
    }
    ctx.globalAlpha = 1; ctx.letterSpacing = '0px';
  };
}
