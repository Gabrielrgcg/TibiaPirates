/** Accept the two outfit shapes already used by TibiaWeb's account API and live lobby. */
export function normalizeCharacter(value, accountBound = false) {
  if (!value || typeof value.name !== 'string') return null;
  const name = value.name.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 29), outfit = value.outfit;
  const looktype = outfit?.looktype ?? outfit?.type;
  if (!name || !Number.isInteger(looktype) || looktype < 1 || looktype > 2000) return null;
  const color = n => Number.isInteger(n) && n >= 0 && n <= 132 ? n : 0;
  return { name, level: Number.isSafeInteger(value.level) && value.level > 0 ? value.level : 1, accountBound,
    outfit: { looktype, head: color(outfit.head), body: color(outfit.body), legs: color(outfit.legs), feet: color(outfit.feet), addons: Number.isInteger(outfit.addons) ? outfit.addons & 3 : 0 } };
}
