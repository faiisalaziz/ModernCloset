import { describe, expect, it } from 'vitest';
import { jsonLdString } from '../../src/components/seo/JsonLd';
import { contactSchema } from '../../src/lib/contact/rules';
import { indexingAllowed, listingRobots, robotsRules } from '../../src/lib/seo';
import { siteJsonLd } from '../../src/server/seo/site-jsonld';
import { formToSettings, settingsFormSchema } from '../../src/server/settings-form';
import { DEFAULT_SETTINGS } from '../../src/server/settings';
import { settingsToForm } from '../../src/server/settings-form';

describe('indexing and robots.txt', () => {
  it('is opt-in, and never on Vercel previews', () => {
    expect(indexingAllowed({})).toBe(false);
    expect(indexingAllowed({ ALLOW_INDEXING: 'false' })).toBe(false);
    expect(indexingAllowed({ ALLOW_INDEXING: 'true' })).toBe(true);
    expect(indexingAllowed({ ALLOW_INDEXING: 'true', VERCEL_ENV: 'production' })).toBe(true);
    expect(indexingAllowed({ ALLOW_INDEXING: 'true', VERCEL_ENV: 'preview' })).toBe(false);
  });

  it('blocks everything when indexing is off', () => {
    expect(robotsRules(false, 'https://shop.example')).toEqual({ rules: [{ userAgent: '*', disallow: '/' }] });
  });

  it('allows the shop, blocks private pages and points to the sitemap', () => {
    const r = robotsRules(true, 'https://shop.example');
    expect(r.sitemap).toBe('https://shop.example/sitemap.xml');
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    expect(rule.allow).toBe('/');
    for (const p of ['/admin', '/api/', '/account', '/cart', '/checkout', '/order/', '/search', '/login']) expect(rule.disallow).toContain(p);
    for (const p of ['/shop', '/product/', '/privacy']) expect(rule.disallow).not.toContain(p);
  });

  it('filtered, sorted or paged listings are noindex (links followed); the plain page is indexable', () => {
    expect(listingRobots({})).toBeUndefined();
    expect(listingRobots({ sort: '' })).toBeUndefined();
    expect(listingRobots({ sort: 'price_asc' })).toEqual({ index: false, follow: true });
    expect(listingRobots({ size: ['M', 'L'] })).toEqual({ index: false, follow: true });
    expect(listingRobots({ page: '2' })).toEqual({ index: false, follow: true });
  });
});

describe('structured data', () => {
  it('can never close its <script> tag', () => {
    const s = jsonLdString({ name: '</script><script>alert(1)</script>', x: 'a b' });
    expect(s).not.toContain('<');
    expect(s).not.toContain(' ');
    expect(JSON.parse(s)).toEqual({ name: '</script><script>alert(1)</script>', x: 'a b' });
  });

  it('Organization and WebSite use only real details', () => {
    const empty = siteJsonLd('https://shop.example', { 'business.name': 'Modern Closet', 'contact.email': '', 'contact.phone': '', 'social.instagram': '' });
    expect(empty[0]).not.toHaveProperty('sameAs');
    expect(empty[0]).not.toHaveProperty('contactPoint');
    expect(empty[1]).toMatchObject({ '@type': 'WebSite', potentialAction: { target: { urlTemplate: 'https://shop.example/search?q={search_term_string}' } } });
    const full = siteJsonLd('https://shop.example', { 'business.name': 'Modern Closet', 'contact.email': 'care@shop.example', 'contact.phone': '', 'social.instagram': 'modern.closet' });
    expect(full[0]).toMatchObject({ sameAs: ['https://www.instagram.com/modern.closet/'], contactPoint: [{ email: 'care@shop.example' }] });
  });
});

describe('contact form rules', () => {
  const ok = { name: 'Arjun', email: ' Arjun@Example.com ', topic: 'returns', message: 'I would like to exchange a size.' };
  it('normalises, and accepts an empty honeypot', () => {
    expect(contactSchema.parse({ ...ok, phone: '', orderNumber: 'web-2026-000001', website: '' })).toMatchObject({ email: 'arjun@example.com', phone: null, orderNumber: 'WEB-2026-000001' });
  });
  it('refuses short messages, unknown topics and extra fields', () => {
    expect(contactSchema.safeParse({ ...ok, message: 'hi' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...ok, topic: 'refund-now' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...ok, status: 'HANDLED' }).success).toBe(false);
    expect(contactSchema.safeParse({ ...ok, message: 'x'.repeat(3001) }).success).toBe(false);
  });
});

describe('contact and legal settings', () => {
  const form = settingsToForm(DEFAULT_SETTINGS);
  it('cleans the Instagram handle and validates emails', () => {
    const s = formToSettings(settingsFormSchema.parse({ ...form, businessName: 'X', instagram: 'https://www.instagram.com/modern.closet/', contactEmail: 'Care@Shop.Example' }));
    expect(s['social.instagram']).toBe('modern.closet');
    expect(s['contact.email']).toBe('care@shop.example');
    expect(settingsFormSchema.safeParse({ ...form, businessName: 'X', grievanceEmail: 'not-an-email' }).success).toBe(false);
    expect(settingsFormSchema.safeParse({ ...form, businessName: 'X', contactPhone: 'call me' }).success).toBe(false);
  });
});
