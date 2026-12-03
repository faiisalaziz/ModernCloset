// Homepage content: the announcement bar, the hero's text and the "collection" tiles.
// Shoppers read it through a short cache (tag "content"); every admin change is validated, audited and
// refreshes the cache. With nothing live, the homepage shows its built-in content (unchanged design).

import { unstable_cache, revalidateTag } from 'next/cache';
import { z } from 'zod';
import type { Prisma, TileTone } from '@/generated/prisma/client';
import { fillAnnouncement, isSafeLink, liveItems } from '@/lib/content/schedule';
import { db } from '@/lib/db';
import { formatINR } from '@/lib/money';
import { logAudit } from '@/server/audit';
import type { CurrentUser } from '@/server/auth/session';
import { getSettings } from '@/server/settings';

type Actor = Pick<CurrentUser, 'id'>;

export type HomeContent = {
  announcement: { text: string; linkUrl: string | null } | null;
  hero: { eyebrow: string | null; heading1: string; heading2: string | null; lede: string | null; ctaLabel: string; ctaUrl: string } | null;
  collections: { id: string; title: string; linkUrl: string; imageUrl: string | null; imageAlt: string | null; usePuffer: boolean; tone: TileTone }[];
};

/** What's live now (pure on the rows, so tests can pass a fixed time). */
export async function loadHomeContent(now = new Date()): Promise<HomeContent> {
  const [announcements, banners, collections, settings] = await Promise.all([
    db.announcement.findMany({ where: { isActive: true } }),
    db.heroBanner.findMany({ where: { isActive: true } }),
    db.featuredCollection.findMany({ where: { isActive: true } }),
    getSettings(),
  ]);
  const free = settings['shipping.freeAbovePaise'];
  const a = liveItems(announcements, now)[0];
  const h = liveItems(banners, now)[0];
  return {
    announcement: a ? { text: fillAnnouncement(a.text, free === null ? null : formatINR(free)), linkUrl: a.linkUrl } : null,
    hero: h ? { eyebrow: h.eyebrow, heading1: h.heading1, heading2: h.heading2, lede: h.lede, ctaLabel: h.ctaLabel, ctaUrl: h.ctaUrl } : null,
    collections: liveItems(collections, now)
      .slice(0, 4)
      .map((c) => ({ id: c.id, title: c.title, linkUrl: c.linkUrl, imageUrl: c.imageUrl, imageAlt: c.imageAlt, usePuffer: c.usePuffer, tone: c.tone })),
  };
}

/** Cached for shoppers (60 s, so scheduled items start and stop within a minute). */
export const getHomeContent = unstable_cache(() => loadHomeContent(), ['home-content'], { tags: ['content'], revalidate: 60 });

function refresh() {
  try {
    revalidateTag('content', 'max');
  } catch {
    // outside a request (tests, scripts)
  }
}

// ───────── Admin ─────────

const LOCAL_DT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const date = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (!v) return null;
    const d = new Date(`${v}:00+05:30`);
    if (!LOCAL_DT.test(v) || Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: 'custom', message: 'Pick a date and time.' });
      return z.NEVER;
    }
    return d;
  });
const text = (min: number, max: number, label: string) => z.string().trim().min(min, { error: `Enter the ${label}.` }).max(max, { error: `Keep the ${label} under ${max} characters.` });
const optional = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, { error: `Keep the ${label} under ${max} characters.` })
    .transform((v) => v || null);
const link = z
  .string()
  .trim()
  .max(300)
  .refine(isSafeLink, { error: 'Use a page on this site (starting with /) or an https:// address.' });
const optionalLink = z
  .string()
  .trim()
  .max(300)
  .transform((v) => v || null)
  .refine((v) => v === null || isSafeLink(v), { error: 'Use a page on this site (starting with /) or an https:// address.' });
const common = {
  isActive: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(999).catch(0),
  startsAt: date,
  endsAt: date,
};
const datesOk = (v: { startsAt: Date | null; endsAt: Date | null }) => !v.startsAt || !v.endsAt || v.endsAt > v.startsAt;
const datesIssue = { error: 'The end must be after the start.', path: ['endsAt'] };

export const announcementSchema = z.object({ text: text(1, 160, 'text'), linkUrl: optionalLink, ...common }).refine(datesOk, datesIssue);
export const heroSchema = z
  .object({
    eyebrow: optional(60, 'small line'),
    heading1: text(1, 40, 'first heading line'),
    heading2: optional(40, 'second heading line'),
    lede: optional(240, 'intro'),
    ctaLabel: text(1, 40, 'button label'),
    ctaUrl: link,
    ...common,
  })
  .refine(datesOk, datesIssue);
export const collectionSchema = z
  .object({
    title: text(1, 40, 'title'),
    linkUrl: link,
    imageUrl: optionalLink, // built-in photos are "/demo/…"; uploads are https Cloudinary URLs
    imagePublicId: optional(300, 'image id'),
    imageAlt: optional(120, 'image description'),
    usePuffer: z.boolean(),
    tone: z.enum(['SAND', 'ACCENT', 'INK', 'STONE']),
    ...common,
  })
  .refine(datesOk, datesIssue)
  .refine((v) => v.usePuffer || !!v.imageUrl, { error: 'Choose a photo, or use the puffer.', path: ['imageUrl'] });

export type ContentKind = 'announcement' | 'hero' | 'collection';
export type ContentResult = { ok: true; message: string; id?: string } | { ok: false; message: string; errors?: Record<string, string> };

const SCHEMAS = { announcement: announcementSchema, hero: heroSchema, collection: collectionSchema } as const;
const ENTITY = { announcement: 'Announcement', hero: 'HeroBanner', collection: 'FeaturedCollection' } as const;

function errorsOf(e: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of e.issues) out[String(i.path[0] ?? 'form')] ??= i.message;
  return out;
}

// Typed per-table access without repeating the same code three times.
function table(tx: Prisma.TransactionClient, kind: ContentKind) {
  const t = kind === 'announcement' ? tx.announcement : kind === 'hero' ? tx.heroBanner : tx.featuredCollection;
  return t as unknown as {
    create(a: { data: object }): Promise<{ id: string }>;
    update(a: { where: { id: string }; data: object }): Promise<object>;
    findUnique(a: { where: { id: string } }): Promise<object | null>;
    delete(a: { where: { id: string } }): Promise<object>;
  };
}

export async function saveContent(actor: Actor, kind: ContentKind, id: string | null, raw: unknown): Promise<ContentResult> {
  const p = SCHEMAS[kind].safeParse(raw);
  if (!p.success) return { ok: false, message: 'Please fix the highlighted fields.', errors: errorsOf(p.error) };
  const r = await db.$transaction(async (tx): Promise<ContentResult> => {
    const t = table(tx, kind);
    if (!id) {
      const created = await t.create({ data: p.data });
      await logAudit({ actor, action: `content.${kind}.create`, entity: ENTITY[kind], entityId: created.id, after: p.data, tx });
      return { ok: true, message: 'Saved.', id: created.id };
    }
    const before = await t.findUnique({ where: { id } });
    if (!before) return { ok: false, message: 'Not found.' };
    await t.update({ where: { id }, data: p.data });
    await logAudit({ actor, action: `content.${kind}.update`, entity: ENTITY[kind], entityId: id, before, after: p.data, tx });
    return { ok: true, message: 'Saved.', id };
  });
  if (r.ok) refresh();
  return r;
}

export async function deleteContent(actor: Actor, kind: ContentKind, id: string): Promise<ContentResult> {
  const r = await db.$transaction(async (tx): Promise<ContentResult> => {
    const t = table(tx, kind);
    const before = await t.findUnique({ where: { id } });
    if (!before) return { ok: false, message: 'Not found.' };
    await t.delete({ where: { id } });
    await logAudit({ actor, action: `content.${kind}.delete`, entity: ENTITY[kind], entityId: id, before, tx });
    return { ok: true, message: 'Deleted.' };
  });
  if (r.ok) refresh();
  return r;
}

export async function listContent() {
  const order = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];
  const [announcements, banners, collections] = await Promise.all([
    db.announcement.findMany({ orderBy: order }),
    db.heroBanner.findMany({ orderBy: order }),
    db.featuredCollection.findMany({ orderBy: order }),
  ]);
  return { announcements, banners, collections };
}

/** Photos that ship with the site, for collection tiles without an upload. */
export const BUILT_IN_PHOTOS = [
  { url: '/demo/tile-tees.jpg', label: 'Tees on hangers' },
  { url: '/demo/tile-trousers.jpg', label: 'Jeans on a rail' },
  { url: '/demo/tile-essentials.jpg', label: 'Knit on a brass hanger' },
  { url: '/demo/rack-bomber.jpg', label: 'Bomber jacket' },
  { url: '/demo/rack-shirt.jpg', label: 'Shirt' },
  { url: '/demo/rack-jeans.jpg', label: 'Jeans' },
  { url: '/demo/rack-hoodie.jpg', label: 'Hoodie' },
  { url: '/demo/rack-tee.jpg', label: 'Tee' },
];
