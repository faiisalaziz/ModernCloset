// SKU format: BRAND-CAT-COLOR-SIZE-NNN, e.g. MC-JCK-BLC-M-014.
// Generated as a starting point; admins can edit any SKU.

/** Short code for a word: first letter, then consonants, then other letters ("Jackets" → "JCK"). */
export function shortCode(text: string, length = 3): string {
  const letters = text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!letters) return 'X'.repeat(length);
  const [first, ...rest] = letters;
  const consonants = rest.filter((c) => !'AEIOU'.includes(c));
  const vowels = rest.filter((c) => 'AEIOU'.includes(c));
  return [first, ...consonants, ...vowels].join('').slice(0, length);
}

/** Size part of a SKU: "Free Size" → "FREESZ", "32" → "32", "xl" → "XL". */
export function sizeCode(size: string): string {
  const s = size.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length <= 6 ? s || 'NA' : shortCode(s, 6);
}

export type SkuParts = { brand: string; category: string; color: string; size: string; number: number };

export function buildSku({ brand, category, color, size, number }: SkuParts): string {
  return [brand.toUpperCase(), shortCode(category), shortCode(color), sizeCode(size), String(number).padStart(3, '0')].join('-');
}

export const SKU_PATTERN = /^[A-Z0-9](?:[A-Z0-9-]{0,38}[A-Z0-9])?$/;
