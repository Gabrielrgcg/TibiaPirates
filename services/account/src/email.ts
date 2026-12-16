// E-mail validation. The address is also the TFS account name: after "Start Playing" the stock client
// logs in with EnterGame.setAccountName(email). Deliberately strict ASCII (no IDN, no quoted local parts):
// it must survive the 8.60 login packet and TFS's `accounts.name` lookup.

const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const TLD = /^[a-z]{2,63}$/;

export const EMAIL_MAX = 254;

/** Returns the canonical (trimmed, lower-case) address, or null if it isn't acceptable. */
export function normalizeEmail(input: string): string | null {
  // Only plain spaces are trimmed (pasted addresses); tabs, newlines and other control characters fail.
  const e = input.replace(/^ +| +$/g, "").toLowerCase();
  if (e.length < 6 || e.length > EMAIL_MAX) return null;
  const at = e.indexOf("@");
  if (at <= 0 || at !== e.lastIndexOf("@")) return null;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (local.length > 64 || !LOCAL.test(local)) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l)) || !TLD.test(labels[labels.length - 1]!)) return null;
  return e;
}
