// Starts server.js on a free port for tests and tools, never the live 8370.
//   const srv = await startServer({ SG_LEAVE_GRACE_MS: '300' });  srv.url, srv.port;  await srv.stop()
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const SERVER = fileURLToPath(new URL('../server.js', import.meta.url));

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export async function startServer(env = {}) {
  const port = env.PORT ?? await freePort();
  const child = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORT: String(port), HOST: 'localhost', SG_DEBUG: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  process.once('exit', () => child.kill());   // never leave a server behind, even if the caller throws
  let log = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${log}`)), 10000);
    const onData = d => { log += d; if (log.includes('Big screen')) { clearTimeout(timer); resolve(); } };
    child.stdout.on('data', onData);
    child.stderr.on('data', d => { log += d; });
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`server exited (${code}):\n${log}`)); });
  });
  child.stdout.on('data', d => { log += d; });
  return {
    port,
    url: `http://localhost:${port}`,
    get log() { return log; },
    stop: () => new Promise(resolve => {
      if (child.exitCode != null || child.signalCode != null) return resolve();
      child.once('exit', () => resolve());
      child.kill();
    }),
  };
}
