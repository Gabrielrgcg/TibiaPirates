// Session tokens: "tw1.<base64url(JSON claims)>.<base64url(HMAC-SHA256)>".
// Signed so verifiers (this service now, TFS patch 0004 later) can reject garbage without a DB hit;
// also recorded server-side (tw_sessions, by SHA-256 of the token) for rotation and revocation.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export interface SessionClaims {
  sub: number; // accounts.id
  jti: string; // 32 hex chars, unique per token
  fam: string; // 32 hex chars, rotation family
  iat: number; // unix seconds
  exp: number; // unix seconds
}

const PREFIX = "tw1";

function mac(data: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(data).digest();
}

export function signToken(claims: SessionClaims, secret: string): string {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const head = `${PREFIX}.${body}`;
  return `${head}.${mac(head, secret).toString("base64url")}`;
}

const HEX32 = /^[0-9a-f]{32}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

export function verifyToken(token: string, secret: string, nowSec: number): SessionClaims | null {
  if (token.length > 512) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) return null;
  const [, body, sig] = parts as [string, string, string];
  if (!B64URL.test(body) || !B64URL.test(sig)) return null;
  const given = Buffer.from(sig, "base64url");
  const want = mac(`${PREFIX}.${body}`, secret);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  let c: unknown;
  try {
    c = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof c !== "object" || c === null) return null;
  const o = c as Record<string, unknown>;
  if (
    !Number.isSafeInteger(o.sub) || (o.sub as number) <= 0 ||
    typeof o.jti !== "string" || !HEX32.test(o.jti) ||
    typeof o.fam !== "string" || !HEX32.test(o.fam) ||
    !Number.isSafeInteger(o.iat) || !Number.isSafeInteger(o.exp)
  ) {
    return null;
  }
  const claims: SessionClaims = { sub: o.sub as number, jti: o.jti, fam: o.fam, iat: o.iat as number, exp: o.exp as number };
  if (nowSec < claims.iat || nowSec >= claims.exp) return null;
  return claims;
}

export function tokenHash(token: string): Buffer {
  return createHash("sha256").update(token).digest();
}
