// Shared look for every email: the site's colours (ink on bone, orange accent), a serif wordmark,
// one column that works on phones, and a footer saying this is a transactional email.
import { Body, Button, Column, Container, Head, Hr, Html, Img, Link, Preview, Row, Section, Text } from '@react-email/components';
import type { ReactNode } from 'react';
import { formatINR } from '@/lib/money';

export const C = { ink: '#1d1d1b', bone: '#f4f3ef', mute: '#5c5b57', sand: '#e8e5dc', stone: '#c9c6bb', accent: '#e8641c', white: '#ffffff' };
const serif = "'Bodoni Moda', Georgia, 'Times New Roman', serif";
const sans = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export const s = {
  h1: { margin: '0 0 12px', fontFamily: serif, fontSize: '28px', lineHeight: '34px', fontWeight: 800, color: C.ink },
  p: { margin: '0 0 14px', fontFamily: sans, fontSize: '15px', lineHeight: '24px', color: C.ink },
  small: { margin: '0 0 8px', fontFamily: sans, fontSize: '13px', lineHeight: '20px', color: C.mute },
  label: { margin: '0 0 4px', fontFamily: sans, fontSize: '11px', letterSpacing: '1.5px', textTransform: 'uppercase' as const, fontWeight: 600, color: C.mute },
  link: { color: C.ink, textDecoration: 'underline' },
};

export type BrandInfo = { name: string; siteUrl: string; supportEmail?: string | null };

export function Layout({ preview, brand, children, admin = false }: { preview: string; brand: BrandInfo; children: ReactNode; admin?: boolean }) {
  return (
    <Html lang="en">
      <Head>
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ margin: 0, padding: '24px 0', backgroundColor: C.bone }}>
        <Container style={{ maxWidth: '560px', width: '100%', margin: '0 auto' }}>
          <Section style={{ padding: '8px 24px 20px' }}>
            <Link href={brand.siteUrl} style={{ fontFamily: serif, fontSize: '22px', fontWeight: 800, letterSpacing: '0.5px', color: C.ink, textDecoration: 'none' }}>
              {brand.name}
            </Link>
            {admin && <Text style={{ ...s.label, margin: '4px 0 0' }}>Store alert</Text>}
          </Section>
          <Section style={{ backgroundColor: C.white, borderRadius: '16px', padding: '28px 24px', border: `1px solid ${C.sand}` }}>{children}</Section>
          <Section style={{ padding: '20px 24px' }}>
            <Text style={s.small}>
              {admin
                ? `Sent to ${brand.name} admins.`
                : `You’re getting this email because of your account or order with ${brand.name}. It’s a service message, not marketing.`}
              {brand.supportEmail && !admin && (
                <>
                  {' '}
                  Questions? Write to{' '}
                  <Link href={`mailto:${brand.supportEmail}`} style={s.link}>
                    {brand.supportEmail}
                  </Link>
                  .
                </>
              )}
            </Text>
            <Text style={s.small}>
              <Link href={brand.siteUrl} style={s.link}>
                {brand.siteUrl.replace(/^https?:\/\//, '')}
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

export function Cta({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: '8px 0 20px' }}>
      <Button href={href} style={{ backgroundColor: C.ink, color: C.white, fontFamily: sans, fontSize: '15px', fontWeight: 600, borderRadius: '999px', padding: '14px 28px', textDecoration: 'none' }}>
        {children}
      </Button>
    </Section>
  );
}

export function Divider() {
  return <Hr style={{ borderColor: C.sand, margin: '20px 0' }} />;
}

/** Fallback link under a button (some email apps block buttons). */
export function LinkFallback({ href }: { href: string }) {
  return (
    <Text style={{ ...s.small, wordBreak: 'break-all' }}>
      Button not working? Paste this link into your browser:{' '}
      <Link href={href} style={s.link}>
        {href}
      </Link>
    </Text>
  );
}

// ───────── Order pieces ─────────

export type EmailItem = { name: string; variant: string; qty: number; lineTotal: number; imageUrl?: string | null };
export type EmailTotals = { subtotal: number; discount: number; shipping: number; cgst: number; sgst: number; igst: number; pricesIncludeGst: boolean; total: number };
export type EmailAddress = { fullName: string; lines: string[]; phone?: string };

export function Items({ items }: { items: EmailItem[] }) {
  return (
    <Section>
      {items.map((i, n) => (
        <Row key={n} style={{ marginBottom: '12px' }}>
          {i.imageUrl ? (
            <Column style={{ width: '64px', verticalAlign: 'top' }}>
              <Img src={i.imageUrl} width="52" height="65" alt="" style={{ borderRadius: '6px', objectFit: 'cover', backgroundColor: C.bone }} />
            </Column>
          ) : null}
          <Column style={{ verticalAlign: 'top' }}>
            <Text style={{ ...s.p, margin: 0, fontWeight: 600 }}>{i.name}</Text>
            <Text style={{ ...s.small, margin: 0 }}>{`${i.variant} · Qty ${i.qty}`}</Text>
          </Column>
          <Column style={{ width: '96px', verticalAlign: 'top', textAlign: 'right' }}>
            <Text style={{ ...s.p, margin: 0 }}>{formatINR(i.lineTotal)}</Text>
          </Column>
        </Row>
      ))}
    </Section>
  );
}

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const st = { ...s.p, margin: '0 0 6px', fontWeight: strong ? 700 : 400, fontSize: strong ? '16px' : '14px' };
  return (
    <Row>
      <Column>
        <Text style={st}>{label}</Text>
      </Column>
      <Column style={{ textAlign: 'right' }}>
        <Text style={st}>{value}</Text>
      </Column>
    </Row>
  );
}

export function Totals({ t }: { t: EmailTotals }) {
  const inc = t.pricesIncludeGst ? ' (included)' : '';
  return (
    <Section>
      <Line label="Subtotal" value={formatINR(t.subtotal)} />
      {t.discount > 0 && <Line label="Discount" value={`−${formatINR(t.discount)}`} />}
      <Line label="Shipping" value={t.shipping ? formatINR(t.shipping) : 'Free'} />
      {t.igst > 0 ? (
        <Line label={`IGST${inc}`} value={formatINR(t.igst)} />
      ) : (
        <>
          <Line label={`CGST${inc}`} value={formatINR(t.cgst)} />
          <Line label={`SGST${inc}`} value={formatINR(t.sgst)} />
        </>
      )}
      <Hr style={{ borderColor: C.ink, margin: '8px 0' }} />
      <Line label="Total" value={formatINR(t.total)} strong />
    </Section>
  );
}

export function Address({ title, a }: { title: string; a: EmailAddress }) {
  return (
    <Section>
      <Text style={s.label}>{title}</Text>
      <Text style={{ ...s.p, margin: 0 }}>
        {a.fullName}
        {a.lines.map((l, i) => (
          <span key={i}>
            <br />
            {l}
          </span>
        ))}
        {a.phone && (
          <>
            <br />
            Phone: {a.phone}
          </>
        )}
      </Text>
    </Section>
  );
}
