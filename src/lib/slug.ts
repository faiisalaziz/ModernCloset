// URL slugs: "Slim-Fit Jeans (Men's)" → "slim-fit-jeans-mens".

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(text: string, maxLength = 80): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // accents
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

/**
 * First free slug: "jeans", then "jeans-2", "jeans-3"… The base is shortened
 * when needed so the suffix still fits within maxLength.
 */
export async function uniqueSlug(base: string, isTaken: (slug: string) => Promise<boolean>, maxLength = 80): Promise<string> {
  const root = slugify(base, maxLength) || 'item';
  if (!(await isTaken(root))) return root;
  for (let n = 2; n < 10_000; n++) {
    const suffix = `-${n}`;
    const candidate = `${root.slice(0, maxLength - suffix.length).replace(/-+$/g, '')}${suffix}`;
    if (!(await isTaken(candidate))) return candidate;
  }
  throw new Error('Could not find a free slug.');
}
