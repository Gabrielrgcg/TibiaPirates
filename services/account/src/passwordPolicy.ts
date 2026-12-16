// Password rules (relaxed on 2026-10-21, user request): 6 to 128 characters, printable ASCII (spaces
// allowed), and no character-class rules. Argon2id (password.ts), the per-account login backoff and the
// CAPTCHA on account creation are what protect accounts, not composition rules.
// The keys below are the widget ids of the Create Account window's "Password Requirements" panel
// (client patch 1009); the client reads them from the checkpassword reply.

export interface PasswordCheck {
  valid: boolean;
  strength: 0 | 1 | 2 | 3 | 4;
  color: string;
  requirements: {
    PasswordLength: boolean;
    InvalidCharacters: boolean; // true = "no invalid characters" (requirement met)
  };
}

export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 128;
// Printable ASCII including space (0x20-0x7E): what the 8.60 client can type and send the same way to
// /api/createaccount and /api/session.
const ALLOWED = /^[\x20-\x7E]*$/;

const COLORS = ["#EC644B", "#EC644B", "#F5AB35", "#F4D03F", "#76EE00"] as const;

export function checkPassword(pw: string): PasswordCheck {
  const requirements = {
    PasswordLength: pw.length >= PASSWORD_MIN && pw.length <= PASSWORD_MAX,
    InvalidCharacters: ALLOWED.test(pw),
  };
  const valid = requirements.PasswordLength && requirements.InvalidCharacters;
  // Informational strength meter only; it never blocks.
  let score = 0;
  if (pw.length >= 10) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw) && requirements.InvalidCharacters) score++;
  if (pw.length >= 16) score++;
  const strength = (requirements.InvalidCharacters ? Math.min(4, Math.max(0, score - 1)) : 0) as PasswordCheck["strength"];
  return { valid, strength, color: COLORS[strength], requirements };
}
