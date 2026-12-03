'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { Button, CheckboxField, SelectField, TextField, TextareaField } from '@/components/admin/Fields';
import { useToast } from '@/components/admin/Toast';
import { publishProblems } from '@/lib/catalog/publish-rules';
import type { VariantDraft } from '@/lib/catalog/variants';
import { discountPercent, rupeesToPaise } from '@/lib/money';
import { saveProductAction, type ProductFormState } from './actions';
import { MarkdownField } from './MarkdownField';
import styles from './products.module.css';
import { VariantBuilder, type ColorOption } from './VariantBuilder';

export type ProductFormValues = {
  id?: string;
  updatedAt?: string;
  skuNumber?: number | null;
  name: string;
  slug: string;
  categoryId: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  tags: string[];
  launchAt: string; // yyyy-mm-ddThh:mm, India time
  showBeforeLaunch: boolean;
  description: string;
  fabric: string;
  fit: string;
  careInstructions: string;
  defaultMrp: string;
  defaultPrice: string;
  gstRateOverride: string;
  hsnCode: string;
  nonReturnable: boolean;
  seoTitle: string;
  seoDescription: string;
  sizeGuideId: string;
  sizeGuideNote: string;
  variants: VariantDraft[];
  imageCount: number;
};

type Options = {
  categories: { id: string; name: string; slug: string }[];
  colors: ColorOption[];
  sizeGuides: { id: string; name: string }[];
  sizeGroups: { name: string; sizes: string[] }[];
  skuBrand: string;
};

const TAGS = [
  { value: 'NEW', label: 'New' },
  { value: 'BESTSELLER', label: 'Bestseller' },
  { value: 'LIMITED', label: 'Limited' },
];

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160);

export function ProductForm({ initial, options }: { initial: ProductFormValues; options: Options }) {
  const isNew = !initial.id;
  const router = useRouter();
  const toast = useToast();
  const [state, action, pending] = useActionState<ProductFormState, FormData>(saveProductAction, {});

  const [name, setName] = useState(initial.name);
  const [slug, setSlug] = useState(initial.slug);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [status, setStatus] = useState(initial.status);
  const [defaultMrp, setDefaultMrp] = useState(initial.defaultMrp);
  const [defaultPrice, setDefaultPrice] = useState(initial.defaultPrice);
  const [sizeGuideId, setSizeGuideId] = useState(initial.sizeGuideId);
  const [sizeGuideNote, setSizeGuideNote] = useState(initial.sizeGuideNote);
  const [hsnCode, setHsnCode] = useState(initial.hsnCode);
  const [variants, setVariants] = useState(initial.variants);
  const [colors, setColors] = useState(options.colors);

  // After a successful save the page re-renders with fresh data (the form is keyed by updatedAt).
  useEffect(() => {
    if (!state.message && !state.notices?.length) return;
    if (state.ok) {
      toast.show(state.message ?? 'Saved.');
      for (const n of state.notices ?? []) toast.show(n, 'info');
      router.refresh();
    } else if (!state.conflict) {
      toast.show(state.message ?? 'Could not save.', 'error');
    }
  }, [state, toast, router]);

  const errors = state.ok ? {} : (state.errors ?? {});
  const category = options.categories.find((c) => c.id === categoryId);
  const problems = publishProblems({
    imageCount: initial.imageCount,
    activeVariantCount: variants.filter((v) => v.isActive).length,
    sizeGuideId,
    sizeGuideNote,
    hsnCode,
  });
  const defaultOff = discountPercent(rupeesToPaise(defaultMrp), rupeesToPaise(defaultPrice));

  return (
    <form action={action} noValidate>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      {initial.updatedAt && <input type="hidden" name="updatedAt" value={initial.updatedAt} />}
      <input type="hidden" name="variants" value={JSON.stringify(variants)} />

      {state.conflict && (
        <div className={`${styles.alert} ${styles.alertRow}`} role="alert">
          <span>{state.message}</span>
          <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
            Reload
          </Button>
        </div>
      )}
      {errors.form && (
        <p className={styles.alert} role="alert">
          {errors.form}
        </p>
      )}

      <div className={styles.formGrid}>
        <div className={styles.mainCol}>
          <section className={styles.section} aria-labelledby="sec-basic">
            <h2 id="sec-basic">Basic info</h2>
            <TextField
              name="name"
              label="Product name"
              required
              maxLength={150}
              value={name}
              error={errors.name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
            />
            <TextField
              name="slug"
              label="URL slug"
              required
              maxLength={160}
              value={slug}
              error={errors.slug}
              hint={`modern-closet.in/products/${slug || '…'}`}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
            />
            <div className={styles.twoCols}>
              <SelectField
                name="categoryId"
                label="Category"
                required
                placeholder="Choose…"
                options={options.categories.map((c) => ({ value: c.id, label: c.name }))}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                error={errors.categoryId}
              />
              <TextField name="launchAt" label="Launch (India time)" type="datetime-local" defaultValue={initial.launchAt} error={errors.launchAt} hint="Optional. Hidden until then, unless you tick “Show before launch”." />
              <CheckboxField name="showBeforeLaunch" label="Show before launch as “Coming soon” with a countdown (no Add to cart until launch)" defaultChecked={initial.showBeforeLaunch} />
            </div>
            <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
              <legend className={styles.groupLabel}>Tags</legend>
              <div className={styles.tagList}>
                {TAGS.map((t) => (
                  <CheckboxField key={t.value} name="tags" label={t.label} value={t.value} defaultChecked={initial.tags.includes(t.value)} />
                ))}
              </div>
            </fieldset>
          </section>

          <section className={styles.section} aria-labelledby="sec-desc">
            <h2 id="sec-desc">Description</h2>
            <MarkdownField name="description" label="Description" defaultValue={initial.description} error={errors.description} />
          </section>

          <section className={styles.section} aria-labelledby="sec-details">
            <h2 id="sec-details">Details</h2>
            <div className={styles.twoCols}>
              <TextField name="fabric" label="Fabric" placeholder="100% cotton" maxLength={200} defaultValue={initial.fabric} error={errors.fabric} />
              <TextField name="fit" label="Fit" placeholder="Relaxed" maxLength={100} defaultValue={initial.fit} error={errors.fit} />
            </div>
            <TextareaField name="careInstructions" label="Care instructions" rows={3} maxLength={2000} defaultValue={initial.careInstructions} error={errors.careInstructions} />
          </section>

          <section className={styles.section} aria-labelledby="sec-variants">
            <h2 id="sec-variants">Variants</h2>
            {isNew ? (
              <p className={styles.sectionHint}>Save the draft first. Then pick colours and sizes here, and add images below.</p>
            ) : (
              <>
                <p className={styles.sectionHint}>Pick colours and sizes, generate the matrix, then set SKU, prices and stock for each. Stock changes are recorded as stock movements.</p>
                <VariantBuilder
                  variants={variants}
                  onChange={setVariants}
                  colors={colors}
                  onColorsChange={setColors}
                  sizeGroups={options.sizeGroups}
                  defaults={{ mrp: defaultMrp, price: defaultPrice }}
                  sku={{ brand: options.skuBrand, category: category?.slug ?? 'XXX', number: initial.skuNumber ?? 0 }}
                  errors={errors}
                />
              </>
            )}
          </section>
        </div>

        <div className={styles.sideCol}>
          <section className={styles.section} aria-labelledby="sec-status">
            <h2 id="sec-status">Status</h2>
            {isNew ? (
              <p className={styles.sectionHint}>New products start as drafts.</p>
            ) : (
              <>
                <SelectField
                  name="status"
                  label="Status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProductFormValues['status'])}
                  error={errors.status}
                  options={[
                    { value: 'DRAFT', label: 'Draft (hidden)' },
                    { value: 'PUBLISHED', label: 'Published (live)' },
                    { value: 'ARCHIVED', label: 'Archived' },
                  ]}
                />
                <ul className={styles.publishChecklist} aria-label="Needed to publish">
                  <li className={initial.imageCount ? styles.done : undefined}>{initial.imageCount ? '✓' : '○'} At least 1 image</li>
                  <li className={variants.some((v) => v.isActive) ? styles.done : undefined}>{variants.some((v) => v.isActive) ? '✓' : '○'} At least 1 active variant</li>
                  <li className={sizeGuideId || sizeGuideNote.trim() ? styles.done : undefined}>{sizeGuideId || sizeGuideNote.trim() ? '✓' : '○'} Size guide or a note</li>
                  <li className={hsnCode.trim() ? styles.done : undefined}>{hsnCode.trim() ? '✓' : '○'} HSN code</li>
                </ul>
                {status === 'PUBLISHED' && problems.length > 0 && <p className={styles.cellError}>Can’t publish yet: {problems.join(' ')}</p>}
              </>
            )}
          </section>

          <section className={styles.section} aria-labelledby="sec-pricing">
            <h2 id="sec-pricing">Pricing defaults</h2>
            <p className={styles.sectionHint}>Pre-fill new variants. Prices include GST.</p>
            <div className={styles.twoCols}>
              <TextField name="defaultMrp" label="MRP ₹" inputMode="decimal" value={defaultMrp} onChange={(e) => setDefaultMrp(e.target.value)} error={errors.defaultMrp} />
              <TextField
                name="defaultPrice"
                label="Selling price ₹"
                inputMode="decimal"
                value={defaultPrice}
                onChange={(e) => setDefaultPrice(e.target.value)}
                error={errors.defaultPrice}
                hint={defaultOff !== null ? `${defaultOff}% off MRP` : undefined}
              />
            </div>
          </section>

          <section className={styles.section} aria-labelledby="sec-gst">
            <h2 id="sec-gst">GST and HSN</h2>
            <TextField
              name="hsnCode"
              label="HSN code"
              inputMode="numeric"
              placeholder="6109"
              maxLength={8}
              value={hsnCode}
              onChange={(e) => setHsnCode(e.target.value)}
              error={errors.hsnCode}
              hint="4, 6 or 8 digits, printed on GST invoices. E.g. 6109 T-shirts, 6205 shirts, 6201 jackets, 6203 trousers. Ask your CA if unsure."
            />
            <CheckboxField name="nonReturnable" label="Final sale (can’t be returned or exchanged)" defaultChecked={initial.nonReturnable} hint="Shoppers see this on the order; a whole category can also be marked final sale." />
            <TextField
              name="gstRateOverride"
              label="GST % for this product"
              inputMode="decimal"
              placeholder="Use the price slabs"
              defaultValue={initial.gstRateOverride}
              error={errors.gstRateOverride}
              hint="Leave empty to use the slabs in Settings (5% up to ₹2,500, 18% above)."
            />
          </section>

          <section className={styles.section} aria-labelledby="sec-size">
            <h2 id="sec-size">Size guide</h2>
            <SelectField
              name="sizeGuideId"
              label="Size guide"
              placeholder={options.sizeGuides.length ? 'None' : 'No size guides yet'}
              options={options.sizeGuides.map((g) => ({ value: g.id, label: g.name }))}
              value={sizeGuideId}
              onChange={(e) => setSizeGuideId(e.target.value)}
              error={errors.sizeGuideId}
            />
            <TextField
              name="sizeGuideNote"
              label="…or a note"
              placeholder="One size fits most"
              maxLength={200}
              value={sizeGuideNote}
              onChange={(e) => setSizeGuideNote(e.target.value)}
              error={errors.sizeGuideNote}
              hint="Use when no size guide applies, e.g. belts or caps."
            />
          </section>

          <section className={styles.section} aria-labelledby="sec-seo">
            <h2 id="sec-seo">SEO</h2>
            <TextField name="seoTitle" label="Page title" maxLength={70} placeholder={name || 'Product name'} defaultValue={initial.seoTitle} error={errors.seoTitle} hint="Up to 70 characters." />
            <TextareaField name="seoDescription" label="Meta description" rows={3} maxLength={160} defaultValue={initial.seoDescription} error={errors.seoDescription} hint="Up to 160 characters." />
          </section>
        </div>
      </div>

      <div className={styles.saveBar}>
        <span className={styles.sub}>{isNew ? 'Saved as a draft.' : `Status: ${status.toLowerCase()}`}</span>
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : isNew ? 'Create draft' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
