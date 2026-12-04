// Test data for the end-to-end database (run by e2e/setup/prepare.ts after migrations and the normal seed).
// Everything here is made up. Passwords are TEST-ONLY values (see USERS) for this throwaway database.
import { randomUUID } from 'node:crypto';
import { db } from '../../src/lib/db';
import { hashPassword } from '../../src/server/auth/passwords';
import { priceOrder, type PricingRules } from '../../src/server/checkout/pricing';
import { guestOrderToken, hashToken } from '../../src/server/orders/access';
import { adminChangeOrderStatus } from '../../src/server/orders/admin';
import { nextOrderNumber } from '../../src/server/orders/number';
import { markOrderPaid } from '../../src/server/payments/mark-paid';
import { getSettings } from '../../src/server/settings';
import { setEmailService } from '../../src/server/email';
import { USERS, PRODUCTS, PINCODES, COUPONS } from '../data';

setEmailService({ send: async () => ({ id: 'fixture' }) }); // fixture orders send nothing

async function settings() {
  const want: Record<string, unknown> = {
    'business.name': 'Modern Closet',
    'business.address': '12 MG Road\nBengaluru, Karnataka 560001',
    'business.state': 'Karnataka',
    'contact.email': 'care@modern-closet.example',
  };
  for (const [key, value] of Object.entries(want)) await db.setting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
}

async function catalogue() {
  for (const p of PRODUCTS) {
    const category = await db.category.findUniqueOrThrow({ where: { slug: p.category } });
    const color = await db.color.findUniqueOrThrow({ where: { name: p.color } });
    await db.product.create({
      data: {
        name: p.name,
        slug: p.slug,
        categoryId: category.id,
        status: 'PUBLISHED',
        description: 'A dependable everyday piece. (end-to-end test product)',
        hsnCode: '6109',
        sizeGuideNote: 'Regular fit. True to size.',
        images: { create: [{ url: p.image, alt: p.name, position: 0, colorId: color.id }] },
        variants: { create: p.sizes.map((s) => ({ sku: `E2E-${p.slug.toUpperCase()}-${s.size}`.slice(0, 60), size: s.size, colorId: color.id, price: p.price, mrp: p.mrp, stock: s.stock })) },
      },
    });
  }
}

async function users() {
  for (const u of Object.values(USERS)) {
    await db.user.create({
      data: { email: u.email, name: u.name, role: u.role, passwordHash: await hashPassword(u.password), emailVerified: new Date(), isBlocked: 'blocked' in u ? u.blocked : false },
    });
  }
}

/** A paid order for a customer, made through the real pricing and payment code, optionally delivered. */
async function paidOrder(userEmail: string, slug: string, size: string, delivered: boolean) {
  const user = await db.user.findUniqueOrThrow({ where: { email: userEmail } });
  const admin = await db.user.findUniqueOrThrow({ where: { email: USERS.admin.email } });
  const s = await getSettings();
  const rules: PricingRules = {
    slabs: s['gst.slabs'],
    defaultRateBps: s['gst.defaultRateBps'],
    pricesIncludeGst: s['gst.pricesIncludeGst'],
    shippingTaxable: s['gst.shippingTaxable'],
    businessState: s['business.state'],
    flatShippingFee: s['shipping.flatFeePaise'],
    freeShippingFrom: s['shipping.freeAbovePaise'],
  };
  const v = await db.productVariant.findFirstOrThrow({ where: { size, product: { slug } }, include: { product: true, color: true } });
  const address = { fullName: user.name!, phone: '9876543210', line1: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', country: 'India' };
  const pricing = priceOrder([{ variantId: v.id, quantity: 1, unitPrice: v.price, gstRateOverride: null, discount: 0 }], 'Karnataka', null, rules);
  const l = pricing.lines[0]!;
  const now = new Date();
  const order = await db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "ProductVariant" SET "reservedStock" = "reservedStock" + 1 WHERE "id" = ${v.id}`;
    const o = await tx.order.create({
      data: {
        orderNumber: await nextOrderNumber(tx, now),
        userId: user.id,
        email: user.email,
        phone: '9876543210',
        status: 'PENDING',
        placedAt: now,
        subtotal: pricing.subtotal,
        discountTotal: 0,
        shippingTotal: pricing.shipping,
        taxTotal: pricing.taxTotal,
        grandTotal: pricing.grandTotal,
        taxableTotal: pricing.taxableTotal,
        cgstTotal: pricing.cgst,
        sgstTotal: pricing.sgst,
        igstTotal: pricing.igst,
        pricesIncludeGst: rules.pricesIncludeGst,
        placeOfSupply: pricing.placeOfSupply,
        shippingAddress: address,
        billingAddress: address,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
        idempotencyKey: `e2e-${randomUUID()}`,
        guestAccessHash: null,
        items: {
          create: {
            variantId: v.id,
            productName: v.product.name,
            sku: v.sku,
            size: v.size,
            colorName: v.color.name,
            hsnCode: v.product.hsnCode,
            mrp: v.mrp,
            unitPrice: l.unitPrice,
            quantity: 1,
            lineTotal: l.lineTotal,
            discountAmount: 0,
            gstRate: l.gstRate,
            gstAmount: l.gstAmount,
            taxableValue: l.taxableValue,
            cgstAmount: l.cgst,
            sgstAmount: l.sgst,
            igstAmount: l.igst,
          },
        },
        statusHistory: { create: { toStatus: 'PENDING', note: 'Order placed (e2e fixture).' } },
      },
    });
    await tx.order.update({ where: { id: o.id }, data: { guestAccessHash: hashToken(guestOrderToken(o.id)) } });
    await tx.stockMovement.create({ data: { variantId: v.id, change: 1, reason: 'RESERVE', refType: 'Order', refId: o.id } });
    return o;
  });
  const rzpOrder = `order_fx${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const payment = await db.payment.create({ data: { orderId: order.id, status: 'CREATED', amount: order.grandTotal, razorpayOrderId: rzpOrder } });
  await markOrderPaid(order.id, payment.id, { id: `pay_fx${randomUUID().replace(/-/g, '').slice(0, 12)}`, order_id: rzpOrder, amount: order.grandTotal, currency: 'INR', status: 'captured', method: 'upi' });
  if (delivered) {
    let from = 'PAID';
    for (const to of ['PROCESSING', 'SHIPPED', 'DELIVERED'] as const) {
      const r = await adminChangeOrderStatus(admin, { orderNumber: order.orderNumber, from, to, ...(to === 'SHIPPED' ? { courierName: 'Delhivery', trackingNumber: 'E2E1234567IN' } : {}) });
      if (!r.ok) throw new Error(`fixture order: ${from} → ${to} failed: ${r.message}`);
      from = to;
    }
  }
  return order.orderNumber;
}

async function main() {
  await settings();
  for (const p of PINCODES) await db.serviceablePincode.create({ data: p });
  for (const c of COUPONS) await db.coupon.create({ data: c });
  await catalogue();
  await users();
  // A delivered order for the return journey.
  const delivered = await paidOrder(USERS.returner.email, 'e2e-oxford-shirt', 'M', true);
  console.log(`e2e fixtures ready (delivered order ${delivered})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
