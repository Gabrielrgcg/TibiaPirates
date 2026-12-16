// Per-account login backoff for POST /api/session (security review P1 F-07, for this path).
// Keying (P4-01) and the atomic admit-before-verify gate (P4-02) live in repo.resolveLogin and
// repo.admitLoginAttempt: the key is the resolved accounts.id, or the database collation's folding of
// the name when no account matches, so lockouts apply equally to names that don't exist.

export const FREE_FAILURES = 4;
export const BASE_LOCK_SEC = 30;
export const MAX_LOCK_SEC = 900;
/** Failures older than this are forgotten. */
export const FAILURE_WINDOW_SEC = 24 * 3600;

/** Seconds an account stays locked once its `failures`-th consecutive failed attempt is admitted. */
export function lockDuration(failures: number): number {
  if (failures <= FREE_FAILURES) return 0;
  return Math.min(MAX_LOCK_SEC, BASE_LOCK_SEC * 2 ** (failures - FREE_FAILURES - 1));
}
