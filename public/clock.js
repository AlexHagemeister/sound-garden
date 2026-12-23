// Server-clock sync for the host pages (screen and phone): how far this device's
// Date.now() is from the server's, measured like NTP. Each ping notes when it left
// and the server stamps when it answered; the sample with the shortest round trip
// is the most trustworthy, so the offset comes from the best of the recent ones.
//
//   const clock = serverClock(msg => ws.send(JSON.stringify(msg)));
//   on { t: 'pong' } from the server:  clock.pong(m)
//   clock.offset                        server time = Date.now() + offset (null until the first pong)
//
// It also notices a dead connection. A phone that loses Wi-Fi or sleeps can keep a socket that
// looks open but carries nothing; onSilent is called when a ping goes SILENT_MS without a pong.

const SILENT_MS = 5000;

export function serverClock(send, { onSilent = () => {} } = {}) {
  const samples = [];   // { rtt, offset }, newest last
  let offset = null;
  let timer = null;
  let sent = 0;
  let waiting = null;   // runs from the oldest unanswered ping
  const answered = () => { clearTimeout(waiting); waiting = null; };

  function ping() {
    send({ t: 'ping', c: Date.now() });
    waiting ??= setTimeout(() => { waiting = null; onSilent(); }, SILENT_MS);
    sent++;
    // a quick burst on (re)connect, then a slow refresh for drift
    timer = setTimeout(ping, sent < 6 ? 300 : 10000);
  }

  return {
    get offset() { return offset; },
    /** Start (or restart, after a reconnect) pinging. */
    start() {
      clearTimeout(timer);
      answered();
      samples.length = 0;   // measured before the gap: either clock may have been set since
      sent = 0;
      ping();
    },
    stop() { clearTimeout(timer); answered(); },
    pong(m) {
      answered();
      const now = Date.now();
      const rtt = now - m.c;
      if (!(rtt >= 0) || typeof m.s !== 'number') return;
      samples.push({ rtt, offset: m.s - (m.c + rtt / 2) });
      if (samples.length > 8) samples.shift();
      offset = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
    },
  };
}
