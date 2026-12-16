// Password hashing. Argon2id (Node's built-in crypto.argon2, Node >= 24.7) is the source of truth,
// stored as a PHC string in tw_account_auth. sha1Hex() exists only because TFS 8.60 compares
// accounts.password against SHA-1 at game login; server patch 0004 (session-token login) removes that.
import { argon2, createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** OWASP Password Storage Cheat Sheet (2025) minimum for Argon2id: m=19 MiB, t=2, p=1. */
export const ARGON2_PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 } as const;

// Upper bounds accepted when verifying a stored hash, so a tampered row can't make us burn RAM/CPU.
const MAX_MEMORY_KIB = 262_144;
const MAX_PASSES = 10;
const MAX_PARALLELISM = 8;

const b64 = (b: Buffer) => b.toString("base64").replace(/=+$/, "");

function derive(password: string, salt: Buffer, p: { memory: number; passes: number; parallelism: number; tagLength: number }) {
  return new Promise<Buffer>((resolve, reject) => {
    argon2("argon2id", { message: password, nonce: salt, ...p }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, ARGON2_PARAMS);
  const { memory: m, passes: t, parallelism: p } = ARGON2_PARAMS;
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(key)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9+/]{11,64})\$([A-Za-z0-9+/]{22,128})$/;

export async function verifyPassword(password: string, phc: string): Promise<boolean> {
  const m = PHC.exec(phc);
  if (!m) return false;
  const memory = Number(m[1]);
  const passes = Number(m[2]);
  const parallelism = Number(m[3]);
  if (memory < 8 * parallelism || memory > MAX_MEMORY_KIB || passes < 1 || passes > MAX_PASSES || parallelism < 1 || parallelism > MAX_PARALLELISM) {
    return false;
  }
  const salt = Buffer.from(m[4]!, "base64");
  const expected = Buffer.from(m[5]!, "base64");
  if (salt.length < 8 || expected.length < 16) return false;
  try {
    const got = await derive(password, salt, { memory, passes, parallelism, tagLength: expected.length });
    return got.length === expected.length && timingSafeEqual(got, expected);
  } catch {
    return false;
  }
}

/** Lower-case hex SHA-1, the format TFS stores in accounts.password (it compares UNHEX(password)). */
export function sha1Hex(password: string): string {
  return createHash("sha1").update(password, "utf8").digest("hex");
}

/** A valid hash of a random secret, verified against when an account doesn't exist (equal timing). */
export const DUMMY_HASH_PROMISE: Promise<string> = hashPassword(randomBytes(24).toString("base64"));
