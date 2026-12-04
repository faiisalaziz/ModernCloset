// Fake Razorpay + Cloudinary for the end-to-end tests (never used outside tests).
//
// Razorpay:  the app's server calls it through RAZORPAY_API_URL (orders, payments, capture, refunds), and
//            it sends signed webhooks back to the app like the real Razorpay. The fake checkout window in the
//            browser (e2e/fakes/checkout.js) "pays" through POST /_e2e/pay.
// Cloudinary: the admin's browser uploads to it (signed upload), and the app's server looks the file up.
//
// Started by Playwright (playwright.config.ts → webServer). State is in memory; GET /_e2e/state shows it.
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { E2E } from '../env';

type Order = { id: string; amount: number; currency: string; receipt: string | null; status: string; notes: Record<string, string> };
type Payment = { id: string; order_id: string; amount: number; currency: string; status: 'captured' | 'failed' | 'refunded'; method: string; captured: boolean; email: string; contact: string; error_code: string | null; error_description: string | null; created_at: number };
type Refund = { id: string; payment_id: string; amount: number; currency: string; status: 'pending' | 'processed' | 'failed' };

const orders = new Map<string, Order>();
const payments = new Map<string, Payment>();
const refunds = new Map<string, Refund>();
const assets = new Map<string, { public_id: string; version: number; format: string; bytes: number; width: number; height: number }>();
const id = (prefix: string) => `${prefix}_${randomBytes(7).toString('hex')}`;
const now = () => Math.floor(Date.now() / 1000);

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}
function json(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(data));
}
function authorized(req: IncomingMessage) {
  const expected = `Basic ${Buffer.from(`${E2E.razorpayKeyId}:${E2E.razorpayKeySecret}`).toString('base64')}`;
  return req.headers.authorization === expected;
}

/** Sends a webhook to the app, signed with the webhook secret, like Razorpay. */
async function webhook(event: string, payload: Record<string, unknown>, delayMs = 150) {
  await new Promise((r) => setTimeout(r, delayMs));
  const raw = JSON.stringify({ entity: 'event', event, payload, created_at: now() });
  const signature = createHmac('sha256', E2E.razorpayWebhookSecret).update(raw).digest('hex');
  await fetch(`${E2E.appUrl}/api/webhooks/razorpay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature, 'x-razorpay-event-id': id('evt') },
    body: raw,
  }).catch(() => {});
}

async function razorpay(req: IncomingMessage, res: ServerResponse, path: string) {
  if (!authorized(req)) return json(res, 401, { error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } });
  const raw = req.method === 'POST' ? await body(req) : '';
  const input = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  let m: RegExpMatchArray | null;

  if (req.method === 'POST' && path === '/v1/orders') {
    const o: Order = { id: id('order'), amount: Number(input.amount), currency: String(input.currency), receipt: (input.receipt as string) ?? null, status: 'created', notes: (input.notes as Record<string, string>) ?? {} };
    orders.set(o.id, o);
    return json(res, 200, o);
  }
  if (req.method === 'GET' && (m = path.match(/^\/v1\/payments\/([^/]+)$/))) {
    const p = payments.get(decodeURIComponent(m[1]!));
    return p ? json(res, 200, p) : json(res, 404, { error: { code: 'BAD_REQUEST_ERROR', description: 'The id provided does not exist' } });
  }
  if (req.method === 'GET' && (m = path.match(/^\/v1\/orders\/([^/]+)\/payments$/))) {
    return json(res, 200, { items: [...payments.values()].filter((p) => p.order_id === decodeURIComponent(m![1]!)) });
  }
  if (req.method === 'POST' && (m = path.match(/^\/v1\/payments\/([^/]+)\/capture$/))) {
    const p = payments.get(decodeURIComponent(m[1]!));
    return p ? json(res, 200, p) : json(res, 404, { error: { description: 'not found' } });
  }
  if (req.method === 'POST' && (m = path.match(/^\/v1\/payments\/([^/]+)\/refund$/))) {
    const p = payments.get(decodeURIComponent(m[1]!));
    if (!p) return json(res, 404, { error: { description: 'not found' } });
    const r: Refund = { id: id('rfnd'), payment_id: p.id, amount: Number(input.amount), currency: 'INR', status: 'pending' };
    refunds.set(r.id, r);
    // Razorpay settles refunds later and says so by webhook.
    void (async () => {
      await new Promise((ok) => setTimeout(ok, 300));
      r.status = 'processed';
      await webhook('refund.processed', { refund: { entity: r }, payment: { entity: p } }, 0);
    })();
    return json(res, 200, r);
  }
  return json(res, 404, { error: { description: `fake razorpay: no route ${req.method} ${path}` } });
}

/** The fake checkout window "pays": succeed or fail, and tell the app by webhook like Razorpay. */
async function pay(req: IncomingMessage, res: ServerResponse) {
  const input = JSON.parse(await body(req)) as { order_id: string; outcome: 'success' | 'fail' };
  const o = orders.get(input.order_id);
  if (!o) return json(res, 404, { error: 'unknown order' });
  const p: Payment = {
    id: id('pay'),
    order_id: o.id,
    amount: o.amount,
    currency: o.currency,
    status: input.outcome === 'success' ? 'captured' : 'failed',
    method: 'upi',
    captured: input.outcome === 'success',
    email: 'e2e@example.com',
    contact: '+919876543210',
    error_code: input.outcome === 'success' ? null : 'BAD_REQUEST_ERROR',
    error_description: input.outcome === 'success' ? null : 'Your bank declined this payment.',
    created_at: now(),
  };
  payments.set(p.id, p);
  if (input.outcome === 'success') {
    o.status = 'paid';
    void webhook('payment.captured', { payment: { entity: p } }, 400);
    const signature = createHmac('sha256', E2E.razorpayKeySecret).update(`${o.id}|${p.id}`).digest('hex');
    return json(res, 200, { razorpay_order_id: o.id, razorpay_payment_id: p.id, razorpay_signature: signature });
  }
  void webhook('payment.failed', { payment: { entity: p } }, 100);
  return json(res, 200, { error: { code: p.error_code, description: p.error_description, reason: 'payment_failed' } });
}

const cloudSign = (params: Record<string, string | number>) =>
  createHash('sha1')
    .update(
      Object.keys(params)
        .sort()
        .map((k) => `${k}=${params[k]}`)
        .join('&') + E2E.cloudinaryApiSecret,
    )
    .digest('hex');

async function cloudinary(req: IncomingMessage, res: ServerResponse, path: string) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, GET', 'access-control-allow-headers': '*' });
    return res.end();
  }
  if (req.method === 'POST' && path.endsWith('/image/upload')) {
    // Multipart from the browser; we only need the folder (and trust the signature check to the app).
    const raw = await body(req);
    const folder = raw.match(/name="folder"\r\n\r\n([^\r]+)/)?.[1] ?? 'unknown';
    const public_id = `${folder}/${randomBytes(6).toString('hex')}`;
    const version = now();
    assets.set(public_id, { public_id, version, format: 'jpg', bytes: Math.max(1, Math.round(raw.length * 0.9)), width: 800, height: 1000 });
    return json(res, 200, { public_id, version, signature: cloudSign({ public_id, version }), format: 'jpg', bytes: assets.get(public_id)!.bytes });
  }
  let m: RegExpMatchArray | null;
  if (req.method === 'GET' && (m = path.match(/\/resources\/image\/upload\/(.+)$/))) {
    const a = assets.get(decodeURIComponent(m[1]!));
    if (!a) return json(res, 404, { error: { message: 'not found' } });
    // A photo the app can show: served by the app itself from /public/demo.
    return json(res, 200, { ...a, resource_type: 'image', secure_url: '/demo/tile-tees.jpg' });
  }
  if (req.method === 'POST' && path.endsWith('/image/destroy')) return json(res, 200, { result: 'ok' });
  return json(res, 404, { error: { message: `fake cloudinary: no route ${req.method} ${path}` } });
}

createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  const run = async () => {
    if (path === '/_e2e/health') return json(res, 200, { ok: true });
    if (path === '/_e2e/pay' && req.method === 'POST') return pay(req, res);
    if (path === '/_e2e/state') return json(res, 200, { orders: [...orders.values()], payments: [...payments.values()], refunds: [...refunds.values()] });
    if (path.startsWith('/v1/') && !path.startsWith('/v1_1/')) return razorpay(req, res, path);
    if (path.startsWith('/v1_1/')) return cloudinary(req, res, path);
    return json(res, 404, { error: 'no route' });
  };
  run().catch((e) => json(res, 500, { error: String(e) }));
}).listen(E2E.fakePort, () => console.log(`fake razorpay/cloudinary on :${E2E.fakePort}`));
