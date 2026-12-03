// Every email the store sends. Each template has: a subject, the React Email body (the plain-text
// version is generated from it), sample data for the preview page, and `secret` when it carries a
// one-time link (its data is encrypted in the outbox and wiped after sending).

import { Img, Link, Section, Text } from '@react-email/components';
import type { ReactElement } from 'react';
import { formatINR } from '@/lib/money';
import { Address, C, Cta, Divider, Items, Layout, LinkFallback, Totals, s, type BrandInfo, type EmailAddress, type EmailItem, type EmailTotals } from './layout';

type Template<P> = {
  label: string;
  audience: 'customer' | 'admin';
  secret?: boolean;
  subject: (p: P, brand: BrandInfo) => string;
  body: (p: P, brand: BrandInfo) => ReactElement;
  sample: P;
};
const define = <P,>(t: Template<P>) => t;

// ───────── Sample data (preview page and tests) ─────────
const SITE = 'https://modern-closet.example';
const sampleItems: EmailItem[] = [
  { name: 'Arctic Puffer Jacket', variant: 'Navy · M', qty: 1, lineTotal: 349_900, imageUrl: null },
  { name: 'Everyday Oxford Shirt', variant: 'White · L', qty: 2, lineTotal: 299_800, imageUrl: null },
];
const sampleTotals: EmailTotals = { subtotal: 649_700, discount: 0, shipping: 0, cgst: 34_993, sgst: 34_994, igst: 0, pricesIncludeGst: true, total: 649_700 };
const sampleAddress: EmailAddress = { fullName: 'Arjun Mehta', lines: ['14 Residency Road', 'Bengaluru, Karnataka 560025'], phone: '98765 43210' };
const orderLink = `${SITE}/order/WEB-2026-000123?t=sample`;

// ───────── Account ─────────

export const welcome = define<{ name: string | null; shopUrl: string }>({
  label: 'Welcome',
  audience: 'customer',
  subject: (_p, b) => `Welcome to ${b.name}`,
  body: (p, b) => (
    <Layout preview="Your account is ready." brand={b}>
      <Text style={s.h1}>Welcome{p.name ? `, ${p.name.split(' ')[0]}` : ''}.</Text>
      <Text style={s.p}>Your email is confirmed and your account is ready. Your bag, addresses and orders are saved here, so checkout is quicker next time.</Text>
      <Cta href={p.shopUrl}>Start shopping</Cta>
    </Layout>
  ),
  sample: { name: 'Arjun Mehta', shopUrl: `${SITE}/shop` },
});

export const verifyEmail = define<{ name: string | null; link: string }>({
  label: 'Verify email',
  audience: 'customer',
  secret: true,
  subject: (_p, b) => `Confirm your email · ${b.name}`,
  body: (p, b) => (
    <Layout preview="Confirm your email address to start ordering." brand={b}>
      <Text style={s.h1}>Confirm your email</Text>
      <Text style={s.p}>Hi {p.name ?? 'there'}, confirm this email address to start ordering.</Text>
      <Cta href={p.link}>Confirm email</Cta>
      <Text style={s.small}>This link expires in 24 hours. If you didn’t sign up, ignore this email.</Text>
      <LinkFallback href={p.link} />
    </Layout>
  ),
  sample: { name: 'Arjun', link: `${SITE}/verify-email?token=sample-token` },
});

export const resetPassword = define<{ name: string | null; link: string }>({
  label: 'Reset password',
  audience: 'customer',
  secret: true,
  subject: (_p, b) => `Reset your password · ${b.name}`,
  body: (p, b) => (
    <Layout preview="Reset your password (link valid for 1 hour)." brand={b}>
      <Text style={s.h1}>Reset your password</Text>
      <Text style={s.p}>Hi {p.name ?? 'there'}, use the button below to choose a new password.</Text>
      <Cta href={p.link}>Choose a new password</Cta>
      <Text style={s.small}>This link expires in 1 hour and works once. If you didn’t ask for this, ignore this email: your password won’t change.</Text>
      <LinkFallback href={p.link} />
    </Layout>
  ),
  sample: { name: 'Arjun', link: `${SITE}/reset-password?token=sample-token` },
});

export const signupExisting = define<{ loginUrl: string; resetUrl: string }>({
  label: 'Sign-up with an existing email',
  audience: 'customer',
  subject: (_p, b) => `Someone tried to sign up with your email · ${b.name}`,
  body: (p, b) => (
    <Layout preview="You already have an account." brand={b}>
      <Text style={s.h1}>You already have an account</Text>
      <Text style={s.p}>Someone tried to create an account with this email, but you already have one.</Text>
      <Cta href={p.loginUrl}>Log in</Cta>
      <Text style={s.small}>
        Forgot your password?{' '}
        <Link href={p.resetUrl} style={s.link}>
          Reset it
        </Link>
        . If this wasn’t you, you can ignore this email.
      </Text>
    </Layout>
  ),
  sample: { loginUrl: `${SITE}/login`, resetUrl: `${SITE}/forgot-password` },
});

// ───────── Orders ─────────

export type OrderEmail = {
  orderNumber: string;
  link: string;
  items: EmailItem[];
  totals: EmailTotals;
  address: EmailAddress;
  invoiceNumber: string | null;
};

export const orderConfirmation = define<OrderEmail>({
  label: 'Order confirmation',
  audience: 'customer',
  subject: (p) => `Order ${p.orderNumber} confirmed`,
  body: (p, b) => (
    <Layout preview={`We’ve received your payment of ${formatINR(p.totals.total)}.`} brand={b}>
      <Text style={s.h1}>Thank you for your order</Text>
      <Text style={s.p}>
        We’ve received your payment for order <b>{p.orderNumber}</b>
        {p.invoiceNumber ? ` (invoice ${p.invoiceNumber})` : ''}. We’ll email you again when it ships.
      </Text>
      <Cta href={p.link}>View your order</Cta>
      <Divider />
      <Items items={p.items} />
      <Divider />
      <Totals t={p.totals} />
      <Divider />
      <Address title="Delivering to" a={p.address} />
    </Layout>
  ),
  sample: { orderNumber: 'WEB-2026-000123', link: orderLink, items: sampleItems, totals: sampleTotals, address: sampleAddress, invoiceNumber: 'MC/26-27/000042' },
});

export const paymentFailed = define<{ orderNumber: string; total: number; retryLink: string; reason: string | null; expiresAt: string | null }>({
  label: 'Payment failed',
  audience: 'customer',
  subject: (p) => `Payment didn’t go through for order ${p.orderNumber}`,
  body: (p, b) => (
    <Layout preview="Your items are still held. You can try again." brand={b}>
      <Text style={s.h1}>Your payment didn’t go through</Text>
      <Text style={s.p}>
        The payment of {formatINR(p.total)} for order <b>{p.orderNumber}</b> failed{p.reason ? `: ${p.reason}` : '.'} You haven’t been charged for it.
      </Text>
      <Text style={s.p}>
        Your items are still held for you
        {p.expiresAt ? ` until ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', timeStyle: 'short' }).format(new Date(p.expiresAt))} (India time)` : ''}. You can try again with
        the same or another payment method.
      </Text>
      <Cta href={p.retryLink}>Retry payment</Cta>
      <Text style={s.small}>If money left your account, it will come back automatically; banks usually take 5–7 working days.</Text>
    </Layout>
  ),
  sample: { orderNumber: 'WEB-2026-000123', total: 649_700, retryLink: orderLink, reason: 'The bank declined the payment', expiresAt: '2026-12-03T10:30:00.000Z' },
});

export const orderShipped = define<{ orderNumber: string; link: string; courier: string; awb: string; trackUrl: string | null; items: EmailItem[] }>({
  label: 'Order shipped',
  audience: 'customer',
  subject: (p) => `Order ${p.orderNumber} has shipped`,
  body: (p, b) => (
    <Layout preview={`On its way with ${p.courier}.`} brand={b}>
      <Text style={s.h1}>Your order is on its way</Text>
      <Text style={s.p}>
        Order <b>{p.orderNumber}</b> has left our warehouse.
      </Text>
      <Section style={{ backgroundColor: C.bone, borderRadius: '12px', padding: '14px 16px', margin: '0 0 16px' }}>
        <Text style={s.label}>Courier</Text>
        <Text style={{ ...s.p, margin: '0 0 8px' }}>{p.courier}</Text>
        <Text style={s.label}>Tracking number</Text>
        <Text style={{ ...s.p, margin: 0, fontWeight: 700 }}>{p.awb}</Text>
      </Section>
      {p.trackUrl ? <Cta href={p.trackUrl}>Track your parcel</Cta> : <Cta href={p.link}>View your order</Cta>}
      <Divider />
      <Items items={p.items} />
    </Layout>
  ),
  sample: { orderNumber: 'WEB-2026-000123', link: orderLink, courier: 'Delhivery', awb: 'DL123456789IN', trackUrl: 'https://www.delhivery.com/track-v2/package/DL123456789IN', items: sampleItems },
});

export const orderDelivered = define<{ orderNumber: string; link: string }>({
  label: 'Order delivered',
  audience: 'customer',
  subject: (p) => `Order ${p.orderNumber} was delivered`,
  body: (p, b) => (
    <Layout preview="We hope you love it." brand={b}>
      <Text style={s.h1}>Delivered</Text>
      <Text style={s.p}>
        Order <b>{p.orderNumber}</b> has been delivered. We hope you love it.
      </Text>
      <Cta href={p.link}>View your order and invoice</Cta>
      <Text style={s.small}>Something not right? Reply to this email and we’ll help.</Text>
    </Layout>
  ),
  sample: { orderNumber: 'WEB-2026-000123', link: orderLink },
});

export const orderCancelled = define<{ orderNumber: string; link: string; paid: boolean; byStore: boolean }>({
  label: 'Order cancelled',
  audience: 'customer',
  subject: (p) => `Order ${p.orderNumber} has been cancelled`,
  body: (p, b) => (
    <Layout preview={p.paid ? 'Your refund is being arranged.' : 'You haven’t been charged.'} brand={b}>
      <Text style={s.h1}>Order cancelled</Text>
      <Text style={s.p}>
        {p.byStore ? 'We’re sorry: we had to cancel' : 'As you asked, we’ve cancelled'} order <b>{p.orderNumber}</b>.
      </Text>
      <Text style={s.p}>{p.paid ? 'You’ll get another email as soon as your refund is on its way.' : 'You haven’t been charged for it.'}</Text>
      <Cta href={p.link}>View your order</Cta>
    </Layout>
  ),
  sample: { orderNumber: 'WEB-2026-000123', link: orderLink, paid: true, byStore: true },
});

export const refundProcessed = define<{ orderNumber: string; link: string; amount: number; full: boolean; why: 'soldOut' | 'cancelled' | null }>({
  label: 'Refund processed',
  audience: 'customer',
  subject: (p) => `Refund of ${formatINR(p.amount)} for order ${p.orderNumber}`,
  body: (p, b) => (
    <Layout preview={`${formatINR(p.amount)} is on its way back to you.`} brand={b}>
      <Text style={s.h1}>Your refund is on its way</Text>
      {p.why === 'soldOut' && <Text style={s.p}>Your payment for order {p.orderNumber} reached us after we could hold your items, and some of them had sold out.</Text>}
      {p.why === 'cancelled' && <Text style={s.p}>A payment for order {p.orderNumber} reached us after the order had been cancelled.</Text>}
      <Text style={s.p}>
        We’ve refunded <b>{formatINR(p.amount)}</b>
        {p.full ? '' : ' (part of your payment)'} for order <b>{p.orderNumber}</b> to your original payment method. Banks usually take 5–7 working days to show it.
      </Text>
      <Cta href={p.link}>View your order</Cta>
    </Layout>
  ),
  sample: { orderNumber: 'WEB-2026-000123', link: orderLink, amount: 349_900, full: false, why: null },
});

export const backInStock = define<{ productName: string; variant: string; link: string; imageUrl: string | null }>({
  label: 'Back in stock',
  audience: 'customer',
  subject: (p) => `Back in stock: ${p.productName}`,
  body: (p, b) => (
    <Layout preview={`${p.productName} (${p.variant}) is available again.`} brand={b}>
      <Text style={s.h1}>It’s back</Text>
      <Text style={s.p}>
        <b>{p.productName}</b> in {p.variant} is available again. Stock is limited, so it may sell out quickly.
      </Text>
      {p.imageUrl && <Img src={p.imageUrl} width="240" height="300" alt={p.productName} style={{ borderRadius: '12px', objectFit: 'cover', margin: '0 0 16px' }} />}
      <Cta href={p.link}>Shop now</Cta>
      <Text style={s.small}>You asked us to tell you when this was back. This is the only email we’ll send about it.</Text>
    </Layout>
  ),
  sample: { productName: 'Arctic Puffer Jacket', variant: 'Navy · M', link: `${SITE}/product/arctic-puffer-jacket`, imageUrl: null },
});

// ───────── Admin alerts ─────────

export const adminNewOrder = define<{ orderNumber: string; adminLink: string; total: number; lines: number; customer: string; city: string }>({
  label: 'Admin: new paid order',
  audience: 'admin',
  subject: (p) => `New order ${p.orderNumber} · ${formatINR(p.total)}`,
  body: (p, b) => (
    <Layout preview={`${p.customer}, ${p.city}`} brand={b} admin>
      <Text style={s.h1}>New paid order</Text>
      <Text style={s.p}>
        <b>{p.orderNumber}</b> · {formatINR(p.total)} · {p.lines} line{p.lines === 1 ? '' : 's'}
        <br />
        {p.customer}, {p.city}
      </Text>
      <Cta href={p.adminLink}>Open in admin</Cta>
    </Layout>
  ),
  sample: { orderNumber: 'WEB-2026-000123', adminLink: `${SITE}/admin/orders/WEB-2026-000123`, total: 649_700, lines: 2, customer: 'Arjun Mehta', city: 'Bengaluru' },
});

export const adminLowStock = define<{ threshold: number; items: { sku: string; product: string; variant: string; available: number; link: string }[] }>({
  label: 'Admin: low stock',
  audience: 'admin',
  subject: (p) => (p.items.length === 1 ? `Low stock: ${p.items[0]!.product} (${p.items[0]!.available} left)` : `Low stock: ${p.items.length} variants`),
  body: (p, b) => (
    <Layout preview="Some variants are running low." brand={b} admin>
      <Text style={s.h1}>Running low</Text>
      <Text style={s.p}>These variants are at or below {p.threshold} available after a sale:</Text>
      {p.items.map((i) => (
        <Text key={i.sku} style={{ ...s.p, margin: '0 0 8px' }}>
          <Link href={i.link} style={s.link}>
            {i.product} · {i.variant}
          </Link>{' '}
          ({i.sku}): <b>{i.available <= 0 ? 'sold out' : `${i.available} left`}</b>
        </Text>
      ))}
    </Layout>
  ),
  sample: { threshold: 5, items: [{ sku: 'MC-JAC-NVY-M-001', product: 'Arctic Puffer Jacket', variant: 'Navy · M', available: 2, link: `${SITE}/admin/inventory` }] },
});

export const adminPaymentIssue = define<{ kind: string; message: string; orderNumber: string | null; adminLink: string }>({
  label: 'Admin: payment issue',
  audience: 'admin',
  subject: (p) => `Payment issue${p.orderNumber ? ` on ${p.orderNumber}` : ''}: ${p.kind.toLowerCase().replace(/_/g, ' ')}`,
  body: (p, b) => (
    <Layout preview={p.message.slice(0, 90)} brand={b} admin>
      <Text style={s.h1}>A payment needs review</Text>
      <Text style={s.p}>
        <b>{p.kind.toLowerCase().replace(/_/g, ' ')}</b>
        {p.orderNumber ? ` · order ${p.orderNumber}` : ''}
      </Text>
      <Text style={s.p}>{p.message}</Text>
      <Text style={s.small}>Payments like this are never marked as paid automatically.</Text>
      <Cta href={p.adminLink}>Open payment issues</Cta>
    </Layout>
  ),
  sample: { kind: 'AMOUNT_MISMATCH', message: 'Razorpay captured ₹6,397 but the order total is ₹6,497.', orderNumber: 'WEB-2026-000123', adminLink: `${SITE}/admin/payment-issues` },
});

// ───────── Returns and exchanges ─────────

type ReturnEmail = { returnNumber: string; orderNumber: string; link: string; type: 'REFUND' | 'EXCHANGE'; items: { name: string; variant: string; qty: number; exchangeTo: string | null }[] };
const sampleReturn: ReturnEmail = {
  returnNumber: 'RET-2026-000007',
  orderNumber: 'WEB-2026-000123',
  link: orderLink,
  type: 'EXCHANGE',
  items: [{ name: 'Arctic Puffer Jacket', variant: 'Navy · M', qty: 1, exchangeTo: 'Navy · L' }],
};

function ReturnLines({ p }: { p: ReturnEmail }) {
  return (
    <Section style={{ backgroundColor: C.bone, borderRadius: '12px', padding: '12px 16px', margin: '0 0 16px' }}>
      {p.items.map((i, n) => (
        <Text key={n} style={{ ...s.p, margin: '0 0 6px' }}>
          {`${i.name} (${i.variant}) × ${i.qty}${i.exchangeTo ? ` → ${i.exchangeTo}` : ''}`}
        </Text>
      ))}
    </Section>
  );
}

export const returnRequested = define<ReturnEmail>({
  label: 'Return requested',
  audience: 'customer',
  subject: (p) => `We’ve received your ${p.type === 'EXCHANGE' ? 'exchange' : 'return'} request ${p.returnNumber}`,
  body: (p, b) => (
    <Layout preview="We’ll review it and get back to you soon." brand={b}>
      <Text style={s.h1}>{p.type === 'EXCHANGE' ? 'Exchange requested' : 'Return requested'}</Text>
      <Text style={s.p}>
        Thanks. We’ve received request <b>{p.returnNumber}</b> for order {p.orderNumber}. We’ll review it, usually within a working day, and email you the next steps.
      </Text>
      <ReturnLines p={p} />
      <Cta href={p.link}>View your order</Cta>
    </Layout>
  ),
  sample: sampleReturn,
});

export const returnApproved = define<ReturnEmail & { method: 'PICKUP' | 'CUSTOMER_SHIPS'; address: string | null }>({
  label: 'Return approved',
  audience: 'customer',
  subject: (p) => `${p.type === 'EXCHANGE' ? 'Exchange' : 'Return'} ${p.returnNumber} approved`,
  body: (p, b) => (
    <Layout preview={p.method === 'PICKUP' ? 'We’ll arrange a pickup.' : 'Please send the item back to us.'} brand={b}>
      <Text style={s.h1}>{p.type === 'EXCHANGE' ? 'Exchange approved' : 'Return approved'}</Text>
      <ReturnLines p={p} />
      {p.method === 'PICKUP' ? (
        <Text style={s.p}>Our courier partner will contact you to pick the item up. Please pack it with its tags, in its original packaging if you still have it.</Text>
      ) : (
        <Text style={s.p}>
          Please pack the item with its tags and send it to us{p.address ? `: ${p.address}` : '.'} Write <b>{p.returnNumber}</b> on the parcel.
        </Text>
      )}
      <Text style={s.p}>
        {p.type === 'EXCHANGE'
          ? 'We’ve put your new size aside. As soon as the original reaches us and passes a quick check, we’ll send the new size.'
          : 'Once the item reaches us and passes a quick check, we’ll refund you to your original payment method.'}
      </Text>
      <Cta href={p.link}>View your order</Cta>
    </Layout>
  ),
  sample: { ...sampleReturn, method: 'CUSTOMER_SHIPS', address: '12 MG Road, Bengaluru, Karnataka 560001' },
});

export const returnRejected = define<ReturnEmail & { reason: string }>({
  label: 'Return rejected',
  audience: 'customer',
  subject: (p) => `About your ${p.type === 'EXCHANGE' ? 'exchange' : 'return'} request ${p.returnNumber}`,
  body: (p, b) => (
    <Layout preview="We couldn’t accept this request." brand={b}>
      <Text style={s.h1}>We couldn’t accept this request</Text>
      <ReturnLines p={p} />
      <Text style={s.p}>{p.reason}</Text>
      <Text style={s.small}>Questions? Reply to this email and we’ll help.</Text>
      <Cta href={p.link}>View your order</Cta>
    </Layout>
  ),
  sample: { ...sampleReturn, reason: 'The item shows signs of wear, so we can’t accept it back.' },
});

export const returnReceived = define<ReturnEmail>({
  label: 'Return received',
  audience: 'customer',
  subject: (p) => `We’ve received your ${p.type === 'EXCHANGE' ? 'exchange' : 'return'} ${p.returnNumber}`,
  body: (p, b) => (
    <Layout preview={p.type === 'EXCHANGE' ? 'Your new size is being packed.' : 'Your refund is next.'} brand={b}>
      <Text style={s.h1}>Got it, thanks</Text>
      <ReturnLines p={p} />
      <Text style={s.p}>
        {p.type === 'EXCHANGE'
          ? 'The item is back with us. Your new size is being packed now; you’ll get a tracking link when it ships.'
          : 'The item is back with us. Your refund will be on its way shortly; we’ll email you when it’s done.'}
      </Text>
      <Cta href={p.link}>View your order</Cta>
    </Layout>
  ),
  sample: sampleReturn,
});

export const adminNewReturn = define<{ returnNumber: string; orderNumber: string; type: 'REFUND' | 'EXCHANGE'; reason: string; lines: number; adminLink: string }>({
  label: 'Admin: new return request',
  audience: 'admin',
  subject: (p) => `New ${p.type === 'EXCHANGE' ? 'exchange' : 'return'} request ${p.returnNumber}`,
  body: (p, b) => (
    <Layout preview={`${p.orderNumber} · ${p.reason}`} brand={b} admin>
      <Text style={s.h1}>New {p.type === 'EXCHANGE' ? 'exchange' : 'return'} request</Text>
      <Text style={s.p}>
        <b>{p.returnNumber}</b> for order {p.orderNumber} · {p.lines} line{p.lines === 1 ? '' : 's'} · {p.reason}
      </Text>
      <Cta href={p.adminLink}>Review in admin</Cta>
    </Layout>
  ),
  sample: { returnNumber: 'RET-2026-000007', orderNumber: 'WEB-2026-000123', type: 'EXCHANGE', reason: 'Wrong size', lines: 1, adminLink: `${SITE}/admin/returns` },
});

// The sender's words are shown as plain text (React escapes them); the subject never contains them.
export const adminContactMessage = define<{ topic: string; name: string; email: string; orderNumber: string | null; excerpt: string; adminLink: string }>({
  label: 'Admin: new contact message',
  audience: 'admin',
  subject: (p) => `New message: ${p.topic}`,
  body: (p, b) => (
    <Layout preview="Someone wrote to you through the contact form." brand={b} admin>
      <Text style={s.h1}>New message</Text>
      <Text style={s.p}>
        <b>{p.topic}</b> from {p.name} ({p.email}){p.orderNumber ? ` about order ${p.orderNumber}` : ''}.
      </Text>
      <Text style={{ ...s.p, whiteSpace: 'pre-wrap' }}>{p.excerpt}</Text>
      <Cta href={p.adminLink}>Open in Messages</Cta>
      <Text style={s.small}>Reply from your own mailbox. The store never auto-replies to the sender.</Text>
    </Layout>
  ),
  sample: { topic: 'An order I placed', name: 'Arjun Mehta', email: 'arjun@example.com', orderNumber: 'WEB-2026-000123', excerpt: 'Hi, can I change the delivery address on my order?', adminLink: `${SITE}/admin/messages` },
});

export const TEMPLATES = {
  welcome,
  verifyEmail,
  resetPassword,
  signupExisting,
  orderConfirmation,
  paymentFailed,
  orderShipped,
  orderDelivered,
  orderCancelled,
  refundProcessed,
  backInStock,
  adminNewOrder,
  adminLowStock,
  adminPaymentIssue,
  returnRequested,
  returnApproved,
  returnRejected,
  returnReceived,
  adminNewReturn,
  adminContactMessage,
} as const;

export type TemplateName = keyof typeof TEMPLATES;
export type TemplateProps<N extends TemplateName> = (typeof TEMPLATES)[N]['sample'];
export const TEMPLATE_NAMES = Object.keys(TEMPLATES) as TemplateName[];
export const isTemplateName = (s: string): s is TemplateName => (TEMPLATE_NAMES as string[]).includes(s);
