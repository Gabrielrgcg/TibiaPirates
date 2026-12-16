import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.SHIP_WARS_PORT || 8787), url = `http://127.0.0.1:${port}`;
const available = async () => { try { const r = await fetch(url + '/api/status', { signal: AbortSignal.timeout(700) }); return (await r.json()).mode?.id === 'ship-wars'; } catch { return false; } };
if (!await available()) {
  const process = spawn(globalThis.process.execPath, ['server.mjs'], { cwd: root, detached: true, windowsHide: true, stdio: 'ignore', env: { ...globalThis.process.env, SHIP_WARS_PORT: String(port) } });
  process.unref();
  for (let i = 0; i < 30 && !await available(); i++) await new Promise(ok => setTimeout(ok, 200));
}
if (!await available()) { console.error('Could not start Ship Wars. Run npm run ship-wars to see the server error.'); globalThis.process.exitCode = 1; }
else {
  console.log('Ship Wars ready at ' + url);
  if (globalThis.process.platform === 'win32') spawn('cmd.exe', ['/c', 'start', '', url], { windowsHide: true, stdio: 'ignore' }).unref();
}
