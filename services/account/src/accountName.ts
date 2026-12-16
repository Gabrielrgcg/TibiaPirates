// Account names: what the player types in the login window's "Account name" field (classic Tibia).
// Since 2026-10-21 the Create Account window asks for one; before that the e-mail address was the account
// name, and those accounts keep logging in with it (accounts.name holds either kind).
// Uniqueness and login are case-insensitive because accounts.name is utf8mb3_general_ci (repo.resolveLogin).
// '@' is not allowed, so a new name can never equal an older e-mail-named account.

export const ACCOUNT_NAME_MIN = 3;
export const ACCOUNT_NAME_MAX = 32;
const RULE = new RegExp(`^[A-Za-z0-9][A-Za-z0-9._-]{${ACCOUNT_NAME_MIN - 1},${ACCOUNT_NAME_MAX - 1}}$`);

export const ACCOUNT_NAME_RULES = `An account name has ${ACCOUNT_NAME_MIN} to ${ACCOUNT_NAME_MAX} characters: letters, numbers, '.', '_' and '-', starting with a letter or a number.`;

/** The name as stored (surrounding plain spaces trimmed, case kept), or null if it breaks the rules. */
export function normalizeAccountName(input: string): string | null {
  if (typeof input !== "string") return null;
  const name = input.replace(/^ +| +$/g, "");
  return RULE.test(name) ? name : null;
}
