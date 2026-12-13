// Server-clock sync for the host pages (screen and phone): how far this device's
// Date.now() is from the server's, measured like NTP. Each ping notes when it left
// and the server stamps when it answered; the sample with the shortest round trip
// is the most trustworthy, so the offset comes from the best of the recent ones.
//
//   const clock = serverClock(msg => ws.send(JSON.stringify(msg)));
//   on { t: 'pong' } from the server:  clock.pong(m)
//   clock.offset                        server time = Date.now() + offset (null until the first pong)

export function serverClock(send) {
  const samples = [];   // { rtt, offset }, newest last
  let offset = null;
  let timer = null;
  let sent = 0;

  function ping() {
    send({ t: 'ping', c: Date.now() });
    sent++;
    // a quick burst on (re)connect, then a slow refresh for drift
    timer = setTimeout(ping, sent < 6 ? 300 : 10000);
  }

  return {
    get offset() { return offset; },
    /** Start (or restart, after a reconnect) pinging. */
    start() { clearTimeout(timer); sent = 0; ping(); },
    stop() { clearTimeout(timer); },
    pong(m) {
      const now = Date.now();
      const rtt = now - m.c;
      if (!(rtt >= 0) || typeof m.s !== 'number') return;
      samples.push({ rtt, offset: m.s - (m.c + rtt / 2) });
      if (samples.length > 8) samples.shift();
      offset = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
    },
  };
}
