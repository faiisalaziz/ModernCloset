import Form from 'next/form';
import Link from 'next/link';
import { paiseToRupeesInput } from '@/lib/money';
import { SHOP_TAGS, TAG_LABELS, clearedQuery, shopHref, type ShopQuery } from '@/lib/shop/query';
import type { ShopFacets } from '@/server/shop/listing';
import type { ShopCategory } from '@/server/shop/visibility';
import styles from './shop.module.css';

export type CategoryLink = { category: ShopCategory; href: string; active: boolean };

/** The filter form. A plain GET form, so it works without JavaScript and every result has its own URL. */
export function Filters({
  action,
  query,
  facets,
  categories,
  allLink,
}: {
  action: string;
  query: ShopQuery;
  facets: ShopFacets;
  categories: CategoryLink[];
  /** "All products" link at the top of the category list. */
  allLink: { href: string; active: boolean };
}) {
  // Re-mount when the URL changes so the checkboxes always show the applied filters.
  const formKey = shopHref(action, query);
  return (
    <Form key={formKey} action={action} className={styles.form} scroll={false}>
      {query.q && <input type="hidden" name="q" value={query.q} />}
      {query.category && <input type="hidden" name="category" value={query.category} />}
      {query.sort !== (query.q ? 'relevance' : 'newest') && <input type="hidden" name="sort" value={query.sort} />}

      <nav className={styles.group} aria-labelledby="f-cat">
        <div id="f-cat" className={styles.groupTitle}>
          Category
        </div>
        <ul className={styles.catList}>
          <li>
            <Link href={allLink.href} className={allLink.active ? styles.catActive : undefined} aria-current={allLink.active ? 'page' : undefined}>
              All products
            </Link>
          </li>
          {categories.map(({ category, href, active }) => (
            <li key={category.id} style={{ paddingLeft: (category.depth - 1) * 14 }}>
              <Link href={href} className={active ? styles.catActive : undefined} aria-current={active ? 'page' : undefined}>
                {category.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {facets.sizes.length > 0 && (
        <fieldset className={styles.group} id="f-size">
          <legend>Size</legend>
          <div className={styles.sizes}>
            {facets.sizes.map((s) => (
              <label key={s} className={styles.pill}>
                <input type="checkbox" name="size" value={s} defaultChecked={query.sizes.includes(s)} />
                <span>{s}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {facets.colors.length > 0 && (
        <fieldset className={styles.group} id="f-colour">
          <legend>Colour</legend>
          <div className={styles.sizes}>
            {facets.colors.map((c) => (
              <label key={c.name} className={styles.pill}>
                <input type="checkbox" name="color" value={c.name.toLowerCase()} defaultChecked={query.colors.includes(c.name.toLowerCase())} />
                <span>
                  <i className={styles.swatch} style={{ background: c.hex }} aria-hidden="true" />
                  {c.name}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className={styles.group} id="f-price">
        <legend>Price (₹)</legend>
        <div className={styles.price}>
          <label>
            Min
            <input
              className={styles.input}
              type="number"
              name="min"
              min={0}
              step={1}
              inputMode="numeric"
              placeholder="0"
              defaultValue={query.min !== null ? paiseToRupeesInput(query.min) : ''}
            />
          </label>
          <span aria-hidden="true" style={{ paddingTop: 18 }}>
            –
          </span>
          <label>
            Max
            <input
              className={styles.input}
              type="number"
              name="max"
              min={0}
              step={1}
              inputMode="numeric"
              placeholder="Any"
              defaultValue={query.max !== null ? paiseToRupeesInput(query.max) : ''}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className={styles.group}>
        <legend>Collections</legend>
        {SHOP_TAGS.map((t) => (
          <label key={t} className={styles.check}>
            <input type="checkbox" name="tag" value={t.toLowerCase()} defaultChecked={query.tags.includes(t)} />
            {TAG_LABELS[t]}
          </label>
        ))}
      </fieldset>

      <fieldset className={styles.group}>
        <legend>Availability</legend>
        <label className={styles.check}>
          <input type="checkbox" name="instock" value="1" defaultChecked={query.inStock} />
          In stock only
        </label>
      </fieldset>

      <div className={styles.formActions}>
        <button type="submit" className="btn btn--solid">
          Apply
        </button>
        <Link href={shopHref(action, clearedQuery(query))} className={styles.clearLink}>
          Clear all
        </Link>
      </div>
    </Form>
  );
}
