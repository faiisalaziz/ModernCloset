import { revalidatePath, revalidateTag } from 'next/cache';

/**
 * Marks cached storefront data as stale after catalogue changes.
 * Storefront pages should tag their product queries with "catalog" and "product:<slug>".
 */
export function revalidateCatalog(slugs: string[] = []) {
  try {
    revalidateTag('catalog', 'max');
    for (const slug of new Set(slugs)) revalidateTag(`product:${slug}`, 'max');
    revalidatePath('/');
  } catch {
    // Outside a Next.js request (tests, scripts): nothing is cached, nothing to do.
  }
}
