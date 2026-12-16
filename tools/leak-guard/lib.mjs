// Pure rules that keep CipSoft assets and secrets out of git. No filesystem access here (see cli.mjs).

const IP_EXTENSIONS = ['.spr', '.dat', '.pic', '.otbm', '.otb'];
const SECRET_EXTENSIONS = ['.pem', '.key', '.p12', '.pfx'];
const MAX_BYTES = 5 * 1024 * 1024;

// First u32 (LE) of known Tibia client files, plus the OTBM identifier.
const IP_SIGNATURES = new Set([
  0x4c220594, 0x4c63f145, // 8.60 spr
  0x4c28b721, 0x4c2c7993, 0x4c6a4cbc, // 8.60 dat
  0x4ae5c3d3, // 8.60 pic
  0x4d42544f, // "OTBM"
]);

const PRIVATE_KEY = /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/;

const base = (p) => p.split(/[\\/]/).pop().toLowerCase();
const ext = (p) => { const b = base(p); const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };

export const ALLOWED_ASSETS = new Set();

export function inspectFile(path, { size, head }) {

  const v = [];
  const add = (rule, detail) => v.push({ path, rule, detail });
  const normalized = path.replace(/\\/g, '/');
  if (/^(?:assets|build|node_modules)\//i.test(normalized)
    || /(?:^|\/)(?:assets\/client\/860|assets\/map\/mainland|world\/web\/assets|naval\/assets\/outfits|\.generated)\//i.test(normalized)
    || /(?:^|\/)(?:tibiacamp\.json|local-secret|[^/]+\.sqlite(?:-wal|-shm)?)$/i.test(normalized)) {
    add('private-data', 'local files cannot be published');
  }
  const e = ext(path);
  const name = base(path);

  if (IP_EXTENSIONS.includes(e)) add('ip-asset-extension', `${e} files are CipSoft assets (bring-your-own)`);
  if (SECRET_EXTENSIONS.includes(e)) add('secret-file', `${e} looks like key material`);
  if ((name === '.env' || name.startsWith('.env.')) && name !== '.env.example') add('secret-file', 'env files hold secrets; commit .env.example instead');

  if (head && head.length >= 4 && IP_SIGNATURES.has(head.readUInt32LE(0))) {
    add('ip-asset-content', `content starts with a Tibia/OTBM signature`);
  }
  if (head && PRIVATE_KEY.test(head.toString('latin1'))) add('private-key', 'contains a private key block');
  if (size > MAX_BYTES) add('large-file', `${(size / 1048576).toFixed(1)} MiB > 5 MiB; game data or build output?`);

  return v;
}
