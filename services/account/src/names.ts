// Character name rules: classic Tibia rules plus a blocklist (docs/GAME_DESIGN.md §3).
// Uniqueness is checked against the database separately (repo.isNameTaken).
import { randomInt } from "node:crypto";
import { NAME_BLOCKLIST } from "./data/name-blocklist.js";

export type NameCheck = { ok: true } | { ok: false; code: NameErrorCode; message: string };
export type NameErrorCode = "length" | "chars" | "spaces" | "capital" | "words" | "repeat" | "blocked";

export const NAME_MIN = 3;
export const NAME_MAX = 25;
const MAX_WORDS = 3;
/** Lower-case particles allowed inside (never at the start of) a name. */
const PARTICLES = new Set(["of", "the", "von", "van", "de", "da", "del", "der", "le", "la"]);

const MESSAGES: Record<NameErrorCode, string> = {
  length: `A name must be between ${NAME_MIN} and ${NAME_MAX} characters long.`,
  chars: "This name contains invalid characters. Use only the letters A-Z and spaces.",
  spaces: "A name can't start or end with a space or contain two spaces in a row.",
  capital: "The first letter of a name has to be a capital letter, and so does the first letter of every word.",
  words: `A name can have at most ${MAX_WORDS} words, each at least 2 letters long, and can't start with a particle.`,
  repeat: "A name can't contain the same letter three times in a row.",
  blocked: "This name is not allowed.",
};

const fail = (code: NameErrorCode): NameCheck => ({ ok: false, code, message: MESSAGES[code] });

const blockWords = new Set<string>(NAME_BLOCKLIST.words);

export function validateCharacterName(name: string): NameCheck {
  if (name.length < NAME_MIN || name.length > NAME_MAX) return fail("length");
  if (!/^[A-Za-z ]+$/.test(name)) return fail("chars");
  if (name !== name.trim() || name.includes("  ")) return fail("spaces");
  if (!/^[A-Z]/.test(name)) return fail("capital");
  const words = name.split(" ");
  if (words.length > MAX_WORDS || words.some((w) => w.length < 2)) return fail("words");
  for (const [i, w] of words.entries()) {
    const lower = w.toLowerCase();
    if (PARTICLES.has(lower) && w === lower) {
      if (i === 0) return fail("words");
      continue;
    }
    if (i === 0 && PARTICLES.has(lower)) return fail("words");
    if (!/^[A-Z][a-z]+$/.test(w)) return fail("capital");
  }
  if (/([a-z])\1\1/i.test(name)) return fail("repeat");
  const lowerWords = words.map((w) => w.toLowerCase());
  if (lowerWords.some((w) => blockWords.has(w))) return fail("blocked");
  const squashed = lowerWords.join("");
  if (NAME_BLOCKLIST.substrings.some((s) => squashed.includes(s))) return fail("blocked");
  return { ok: true };
}

// "Suggest Name" (generatecharactername): syllable-based fantasy names, always rule-conforming.
const ONSETS = ["B", "C", "D", "F", "G", "H", "J", "K", "L", "M", "N", "P", "R", "S", "T", "V", "W", "Z", "Br", "Dr", "Gr", "Kr", "Th", "El", "Ar", "Or", "Al"];
const VOWELS = ["a", "e", "i", "o", "u", "ae", "ia", "io", "ea"];
const CODAS = ["n", "r", "l", "s", "th", "nd", "rk", "m", "x", "ld", "ric", "mir", "dor", "wen", "nis"];

function word(): string {
  const syllables = randomInt(1, 3);
  let w = ONSETS[randomInt(ONSETS.length)]!;
  for (let i = 0; i < syllables; i++) {
    w += VOWELS[randomInt(VOWELS.length)]! + CODAS[randomInt(CODAS.length)]!.toLowerCase();
  }
  return w;
}

export function generateCharacterName(): string {
  for (;;) {
    const n = randomInt(3) === 0 ? `${word()} ${word()}` : word();
    if (validateCharacterName(n).ok) return n;
  }
}
