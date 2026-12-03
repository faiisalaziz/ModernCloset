// Demo data for trying the store locally:  npm run demo:data
//
// Adds (only what's missing; safe to run again):
//   • store settings: business name/address/state (Karnataka), so checkout works
//   • serviceable pincodes in a few states (one with its own shipping charge)
//   • categories (with subcategories), colours and 9 published products with sizes, stock
//     (some low, one sold out), MRP/sale prices, HSN codes and photos from public/demo
//   • coupons: WELCOME10, FLAT200, JACKETS15, LASTONE (1 use) and OLD5 (expired)
//   • a demo customer and a demo staff account (password below; development only)
//   • ~14 paid demo orders over the last 4 weeks, made through the real order, payment and
//     status code, so the dashboard, orders, invoices and reports have something to show
//
// Never run this against production: it refuses unless DATABASE_URL points at localhost.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { db } from '../src/lib/db';
import { setEmailService } from '../src/server/email';
import { hashPassword } from '../src/server/auth/passwords';
import { priceOrder, type PricingRules } from '../src/server/checkout/pricing';
import { checkCoupon } from '../src/server/coupons/coupons';
import { nextOrderNumber } from '../src/server/orders/number';
import { guestOrderToken, hashToken } from '../src/server/orders/access';
import { adminChangeOrderStatus } from '../src/server/orders/admin';
import { markOrderPaid } from '../src/server/payments/mark-paid';
import { getSettings } from '../src/server/settings';

/** Demo logins (development only). Change it here if you like, then run the script again. */
export const DEMO_PASSWORD = 'Demo-Puffer-Jacket-26';
const DEMO_CUSTOMER = 'customer@demo.modern-closet.example';
const DEMO_STAFF = 'staff@demo.modern-closet.example';
const DEMO_ORDER_DOMAIN = '@demo.modern-closet.example';

const url = process.env.DATABASE_URL ?? '';
if (!/@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url)) {
  console.error('demo:data only runs against a local database (DATABASE_URL must point at localhost).');
  process.exit(1);
}

// Demo orders "email" fake addresses; don't send anything (they still show as sent in Admin › Emails).
setEmailService({ async send() {} });

const DAY = 86_400_000;
const rupees = (r: number) => Math.round(r * 100);

async function settings() {
  const want: Record<string, unknown> = {
    'business.name': 'Modern Closet',
    'business.address': '12 MG Road\nBengaluru, Karnataka 560001',
    'business.state': 'Karnataka',
  };
  for (const [key, value] of Object.entries(want)) {
    const row = await db.setting.findUnique({ where: { key } });
    if (!row || row.value === '' || row.value === null) await db.setting.upsert({ where: { key }, create: { key, value: value as never }, update: { value: value as never } });
  }
}

async function pincodes() {
  const list = [
    { pincode: '560001', city: 'Bengaluru', state: 'Karnataka' },
    { pincode: '560034', city: 'Bengaluru', state: 'Karnataka' },
    { pincode: '400001', city: 'Mumbai', state: 'Maharashtra' },
    { pincode: '411001', city: 'Pune', state: 'Maharashtra' },
    { pincode: '110001', city: 'New Delhi', state: 'Delhi', shippingCharge: rupees(49) },
    { pincode: '600001', city: 'Chennai', state: 'Tamil Nadu' },
    { pincode: '700001', city: 'Kolkata', state: 'West Bengal' },
    { pincode: '500001', city: 'Hyderabad', state: 'Telangana' },
  ];
  for (const p of list) await db.serviceablePincode.upsert({ where: { pincode: p.pincode }, create: { ...p, shippingCharge: p.shippingCharge ?? null }, update: {} });
}

async function category(slug: string, name: string, parentSlug: string | null, sortOrder: number) {
  const parentId = parentSlug ? (await db.category.findUniqueOrThrow({ where: { slug: parentSlug } })).id : null;
  return db.category.upsert({ where: { slug }, create: { slug, name, parentId, sortOrder }, update: {} });
}

async function color(name: string, hex: string) {
  const existing = await db.color.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
  return existing ?? db.color.create({ data: { name, hex } });
}

type DemoProduct = {
  slug: string;
  name: string;
  category: string;
  photo: string;
  price: number; // rupees
  mrp: number;
  hsn: string;
  sizes: string[];
  colors: string[];
  stock: (size: string, color: string) => number;
  tags?: ('NEW' | 'BESTSELLER' | 'LIMITED')[];
  fabric: string;
  fit: string;
  description: string;
  cost: number; // rupees, for stock valuation
};

const PRODUCTS: DemoProduct[] = [
  {
    slug: 'arctic-puffer-jacket',
    name: 'Arctic Puffer Jacket',
    category: 'puffers',
    photo: 'puffer-shade.webp',
    price: 5999,
    mrp: 7499,
    hsn: '6201',
    sizes: ['M', 'L', 'XL'],
    colors: ['Black', 'Olive'],
    stock: (s, c) => (c === 'Olive' && s === 'XL' ? 0 : s === 'M' ? 3 : 9),
    tags: ['NEW', 'LIMITED'],
    fabric: 'Recycled nylon shell, synthetic down fill',
    fit: 'Regular fit',
    description: 'Warm, light and packable. Water-repellent shell, high collar and zip pockets.',
    cost: 2600,
  },
  {
    slug: 'classic-bomber-jacket',
    name: 'Classic Bomber Jacket',
    category: 'bombers',
    photo: 'rack-bomber.jpg',
    price: 3999,
    mrp: 3999,
    hsn: '6201',
    sizes: ['S', 'M', 'L', 'XL'],
    colors: ['Olive', 'Black'],
    stock: (s) => (s === 'S' ? 4 : 12),
    tags: ['BESTSELLER'],
    fabric: 'Cotton-nylon twill, rib trims',
    fit: 'Regular fit',
    description: 'The everyday bomber: ribbed collar, cuffs and hem, two-way zip, inner pocket.',
    cost: 1700,
  },
  {
    slug: 'everyday-hoodie',
    name: 'Everyday Hoodie',
    category: 'hoodies',
    photo: 'rack-hoodie.jpg',
    price: 1899,
    mrp: 2299,
    hsn: '6110',
    sizes: ['S', 'M', 'L', 'XL', 'XXL'],
    colors: ['Grey', 'Black'],
    stock: () => 15,
    tags: ['BESTSELLER'],
    fabric: '80% cotton, 20% polyester fleece',
    fit: 'Relaxed fit',
    description: 'Brushed-back fleece, double-layer hood, kangaroo pocket.',
    cost: 700,
  },
  {
    slug: 'essential-crew-tee',
    name: 'Essential Crew Tee',
    category: 't-shirts',
    photo: 'rack-tee.jpg',
    price: 799,
    mrp: 799,
    hsn: '6109',
    sizes: ['S', 'M', 'L', 'XL'],
    colors: ['White', 'Black', 'Navy'],
    stock: (s, c) => (c === 'Navy' && s === 'S' ? 2 : 25),
    fabric: '100% combed cotton, 180 GSM',
    fit: 'Regular fit',
    description: 'A clean crew neck that keeps its shape wash after wash.',
    cost: 260,
  },
  {
    slug: 'heavyweight-pocket-tee',
    name: 'Heavyweight Pocket Tee',
    category: 't-shirts',
    photo: 'tile-tees.jpg',
    price: 1199,
    mrp: 1499,
    hsn: '6109',
    sizes: ['M', 'L', 'XL'],
    colors: ['Sand', 'Olive'],
    stock: () => 18,
    tags: ['NEW'],
    fabric: '100% cotton, 240 GSM',
    fit: 'Boxy fit',
    description: 'Thick, structured cotton with a chest pocket and a slightly dropped shoulder.',
    cost: 420,
  },
  {
    slug: 'oxford-button-down-shirt',
    name: 'Oxford Button-Down Shirt',
    category: 'shirts',
    photo: 'rack-shirt.jpg',
    price: 2299,
    mrp: 2299,
    hsn: '6205',
    sizes: ['S', 'M', 'L', 'XL'],
    colors: ['White', 'Navy'],
    stock: (s) => (s === 'XL' ? 5 : 14),
    fabric: '100% cotton Oxford',
    fit: 'Slim fit',
    description: 'Soft Oxford cloth, button-down collar, curved hem. Dress it up or down.',
    cost: 850,
  },
  {
    slug: 'straight-fit-jeans',
    name: 'Straight Fit Jeans',
    category: 'jeans',
    photo: 'rack-jeans.jpg',
    price: 2799,
    mrp: 3299,
    hsn: '6203',
    sizes: ['30', '32', '34', '36'],
    colors: ['Indigo'],
    stock: (s) => (s === '36' ? 3 : 16),
    tags: ['BESTSELLER'],
    fabric: '98% cotton, 2% elastane denim, 12 oz',
    fit: 'Straight fit',
    description: 'Mid-rise, straight through the leg, with a little stretch for comfort.',
    cost: 1100,
  },
  {
    slug: 'tapered-chino-trousers',
    name: 'Tapered Chino Trousers',
    category: 'trousers',
    photo: 'tile-trousers.jpg',
    price: 2199,
    mrp: 2199,
    hsn: '6203',
    sizes: ['30', '32', '34', '36'],
    colors: ['Sand', 'Navy'],
    stock: () => 11,
    fabric: '97% cotton twill, 3% elastane',
    fit: 'Tapered fit',
    description: 'A sharp, tapered chino with a soft stretch twill.',
    cost: 820,
  },
  {
    slug: 'essentials-leather-belt',
    name: 'Essentials Leather Belt',
    category: 'accessories',
    photo: 'tile-essentials.jpg',
    price: 1499,
    mrp: 1499,
    hsn: '4203',
    sizes: ['Free Size'],
    colors: ['Black'],
    stock: () => 30,
    fabric: 'Full-grain leather, brushed metal buckle',
    fit: 'Adjustable',
    description: 'A 35 mm full-grain leather belt that goes with jeans and chinos.',
    cost: 450,
  },
];

const HEX: Record<string, string> = { Black: '#111111', Olive: '#5b5f3a', Grey: '#8a8a8a', White: '#f5f5f2', Navy: '#1f2a44', Sand: '#c9b38f', Indigo: '#2f3e66' };

async function products() {
  const colorIds = new Map<string, string>();
  for (const [name, hex] of Object.entries(HEX)) colorIds.set(name, (await color(name, hex)).id);
  let skuNo = ((await db.product.aggregate({ _max: { skuNumber: true } }))._max.skuNumber ?? 0) + 1;
  let made = 0;
  for (const p of PRODUCTS) {
    if (await db.product.findUnique({ where: { slug: p.slug } })) continue;
    const cat = await db.category.findUniqueOrThrow({ where: { slug: p.category } });
    const n = skuNo++;
    const catCode = cat.slug.replace(/[^a-z]/g, '').slice(0, 3).toUpperCase();
    await db.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          slug: p.slug,
          name: p.name,
          categoryId: cat.id,
          status: 'PUBLISHED',
          tags: p.tags ?? [],
          hsnCode: p.hsn,
          sizeGuideNote: p.sizes.length === 1 ? 'One size, adjustable.' : 'True to size. If between sizes, size up for a relaxed fit.',
          fabric: p.fabric,
          fit: p.fit,
          description: p.description,
          careInstructions: 'Machine wash cold, inside out. Do not tumble dry.',
          defaultMrp: rupees(p.mrp),
          defaultPrice: rupees(p.price),
          skuNumber: n,
          images: { create: [{ url: `/demo/${p.photo}`, alt: p.name, position: 0 }] },
        },
      });
      for (const c of p.colors) {
        for (const size of p.sizes) {
          const stock = p.stock(size, c);
          const sku = `MC-${catCode}-${c.slice(0, 3).toUpperCase()}-${size.replace(/\s+/g, '').toUpperCase()}-${String(n).padStart(3, '0')}`;
          const v = await tx.productVariant.create({
            data: { productId: product.id, sku, size, colorId: colorIds.get(c)!, mrp: rupees(p.mrp), price: rupees(p.price), stock, costPrice: rupees(p.cost) },
          });
          if (stock > 0) await tx.stockMovement.create({ data: { variantId: v.id, change: stock, reason: 'RESTOCK', refType: 'Demo', note: 'Demo data' } });
        }
      }
    });
    made++;
  }
  return made;
}

async function coupons() {
  const jackets = await db.category.findUniqueOrThrow({ where: { slug: 'jackets' } });
  const list = [
    { code: 'WELCOME10', description: 'Demo: 10% off a first order, up to ₹300', type: 'PERCENT' as const, value: 1000, maxDiscount: rupees(300), firstOrderOnly: true },
    { code: 'FLAT200', description: 'Demo: ₹200 off orders from ₹1,999', type: 'FLAT' as const, value: rupees(200), minOrderTotal: rupees(1999), perUserLimit: 2 },
    { code: 'JACKETS15', description: 'Demo: 15% off jackets (not sale items)', type: 'PERCENT' as const, value: 1500, excludeDiscounted: true, categories: [jackets.id] },
    { code: 'LASTONE', description: 'Demo: only one use in total', type: 'PERCENT' as const, value: 500, usageLimit: 1 },
    { code: 'OLD5', description: 'Demo: already expired', type: 'PERCENT' as const, value: 500, startsAt: new Date(Date.now() - 60 * DAY), endsAt: new Date(Date.now() - 30 * DAY) },
  ];
  for (const { categories = [], ...c } of list) {
    if (await db.coupon.findUnique({ where: { code: c.code } })) continue;
    await db.coupon.create({ data: { ...c, categories: { create: categories.map((categoryId) => ({ categoryId })) } } });
  }
}

async function accounts() {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  for (const [email, name, role] of [
    [DEMO_CUSTOMER, 'Demo Customer', 'CUSTOMER'],
    [DEMO_STAFF, 'Demo Staff', 'STAFF'],
  ] as const) {
    await db.user.upsert({ where: { email }, create: { email, name, role, passwordHash, emailVerified: new Date(), phone: '9876543210' }, update: {} });
  }
  const customer = await db.user.findUniqueOrThrow({ where: { email: DEMO_CUSTOMER } });
  if (!(await db.address.count({ where: { userId: customer.id } }))) {
    await db.address.create({ data: { userId: customer.id, fullName: 'Demo Customer', phone: '9876543210', line1: '14 Residency Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560034', isDefault: true } });
  }
}

// ───────── Demo orders (through the real order and payment code) ─────────

const PEOPLE = [
  { name: 'Arjun Mehta', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
  { name: 'Rohan Iyer', city: 'Chennai', state: 'Tamil Nadu', pincode: '600001' },
  { name: 'Kabir Shah', city: 'Mumbai', state: 'Maharashtra', pincode: '400001' },
  { name: 'Vikram Rao', city: 'Hyderabad', state: 'Telangana', pincode: '500001' },
  { name: 'Aditya Sen', city: 'Kolkata', state: 'West Bengal', pincode: '700001' },
  { name: 'Nikhil Verma', city: 'New Delhi', state: 'Delhi', pincode: '110001' },
  { name: 'Siddharth Nair', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
];

async function placePaidOrder(opts: { lines: { slug: string; size: string; color: string; qty: number }[]; daysAgo: number; person: (typeof PEOPLE)[number]; coupon?: string; userId?: string; email?: string }) {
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
  const email = opts.email ?? `${opts.person.name.toLowerCase().replace(/\s+/g, '.')}${DEMO_ORDER_DOMAIN}`;
  const address = { fullName: opts.person.name, phone: '9876543210', line1: `${10 + opts.daysAgo} Park Street`, city: opts.person.city, state: opts.person.state, pincode: opts.person.pincode, country: 'India' };
  const pin = await db.serviceablePincode.findUniqueOrThrow({ where: { pincode: opts.person.pincode } });

  const found = await Promise.all(
    opts.lines.map((l) =>
      db.productVariant.findFirst({
        where: { size: l.size, product: { slug: l.slug }, color: { name: l.color } },
        include: { product: { select: { name: true, hsnCode: true, gstRateOverride: true, images: { take: 1, select: { url: true } } } }, color: { select: { name: true } } },
      }),
    ),
  );
  // Sold out in the demo stock: skip this order.
  if (found.some((v, i) => !v || v.stock - v.reservedStock < opts.lines[i]!.qty)) return null;
  const variants = found.map((v, i) => ({ v: v!, qty: opts.lines[i]!.qty }));

  const orderId = await db.$transaction(async (tx) => {
    const items = variants.map(({ v, qty }) => ({ variantId: v.id, quantity: qty }));
    let lineDiscounts = new Map<string, number>();
    let coupon: { id: string; code: string } | null = null;
    if (opts.coupon) {
      const c = await tx.coupon.findUnique({ where: { code: opts.coupon } });
      const check = c ? await checkCoupon(tx, { id: c.id }, { items, identity: { userId: opts.userId ?? null, email }, now: new Date(), stage: 'checkout' }) : null;
      if (check?.ok) {
        lineDiscounts = check.result.lineDiscounts;
        coupon = { id: check.couponId, code: check.code };
      }
    }
    const pricing = priceOrder(
      variants.map(({ v, qty }) => ({ variantId: v.id, quantity: qty, unitPrice: v.price, gstRateOverride: v.product.gstRateOverride, discount: lineDiscounts.get(v.id) ?? 0 })),
      opts.person.state,
      pin.shippingCharge,
      rules,
    );
    for (const { v, qty } of variants) await tx.$executeRaw`UPDATE "ProductVariant" SET "reservedStock" = "reservedStock" + ${qty} WHERE "id" = ${v.id}`;
    const now = new Date();
    const order = await tx.order.create({
      data: {
        orderNumber: await nextOrderNumber(tx, now),
        userId: opts.userId ?? null,
        email,
        phone: '9876543210',
        status: 'PENDING',
        placedAt: now,
        subtotal: pricing.subtotal,
        discountTotal: pricing.discount,
        couponId: coupon?.id ?? null,
        couponCode: coupon?.code ?? null,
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
        idempotencyKey: `demo-${randomUUID()}`,
        items: {
          create: pricing.lines.map((l) => {
            const { v } = variants.find((x) => x.v.id === l.variantId)!;
            return {
              variantId: v.id,
              productName: v.product.name,
              sku: v.sku,
              size: v.size,
              colorName: v.color.name,
              imageUrl: v.product.images[0]?.url ?? null,
              hsnCode: v.product.hsnCode,
              mrp: v.mrp,
              unitPrice: l.unitPrice,
              quantity: l.quantity,
              lineTotal: l.lineTotal,
              discountAmount: l.discount,
              gstRate: l.gstRate,
              gstAmount: l.gstAmount,
              taxableValue: l.taxableValue,
              cgstAmount: l.cgst,
              sgstAmount: l.sgst,
              igstAmount: l.igst,
            };
          }),
        },
        statusHistory: { create: { toStatus: 'PENDING', note: 'Order placed; awaiting payment. (demo)' } },
      },
    });
    if (!opts.userId) await tx.order.update({ where: { id: order.id }, data: { guestAccessHash: hashToken(guestOrderToken(order.id)) } });
    await tx.stockMovement.createMany({ data: variants.map(({ v, qty }) => ({ variantId: v.id, change: qty, reason: 'RESERVE' as const, refType: 'Order', refId: order.id })) });
    return order.id;
  });

  // Pay it through the real payment code (a made-up "captured" Razorpay payment; nothing is charged).
  const order = await db.order.findUniqueOrThrow({ where: { id: orderId } });
  const rzpOrder = `order_demo${randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const payment = await db.payment.create({ data: { orderId, status: 'CREATED', amount: order.grandTotal, razorpayOrderId: rzpOrder } });
  await markOrderPaid(orderId, payment.id, { id: `pay_demo${randomUUID().replace(/-/g, '').slice(0, 10)}`, order_id: rzpOrder, amount: order.grandTotal, currency: 'INR', status: 'captured', method: 'upi' });
  return order.orderNumber;
}

async function demoOrders() {
  if (await db.order.count({ where: { email: { endsWith: DEMO_ORDER_DOMAIN } } })) return 0;
  const admin = await db.user.findFirst({ where: { role: 'ADMIN', isBlocked: false, deletedAt: null }, orderBy: { createdAt: 'asc' } });
  if (!admin) {
    console.warn('No admin account yet (npm run create-admin), so demo orders are left unshipped.');
  }
  const customer = await db.user.findUniqueOrThrow({ where: { email: DEMO_CUSTOMER } });
  const P = PEOPLE;
  const plan: { daysAgo: number; person: (typeof P)[number]; lines: { slug: string; size: string; color: string; qty: number }[]; coupon?: string; status: 'PAID' | 'PROCESSING' | 'SHIPPED' | 'DELIVERED'; mine?: boolean }[] = [
    { daysAgo: 26, person: P[0]!, lines: [{ slug: 'classic-bomber-jacket', size: 'M', color: 'Olive', qty: 1 }], status: 'DELIVERED' },
    { daysAgo: 23, person: P[1]!, lines: [{ slug: 'essential-crew-tee', size: 'L', color: 'White', qty: 3 }], status: 'DELIVERED' },
    { daysAgo: 21, person: P[2]!, lines: [{ slug: 'straight-fit-jeans', size: '32', color: 'Indigo', qty: 1 }, { slug: 'essentials-leather-belt', size: 'Free Size', color: 'Black', qty: 1 }], status: 'DELIVERED' },
    { daysAgo: 18, person: P[3]!, lines: [{ slug: 'everyday-hoodie', size: 'L', color: 'Grey', qty: 1 }], coupon: 'FLAT200', status: 'DELIVERED' },
    { daysAgo: 15, person: P[4]!, lines: [{ slug: 'oxford-button-down-shirt', size: 'M', color: 'White', qty: 2 }], status: 'DELIVERED' },
    { daysAgo: 12, person: P[5]!, lines: [{ slug: 'arctic-puffer-jacket', size: 'L', color: 'Black', qty: 1 }], status: 'DELIVERED' },
    { daysAgo: 10, person: P[6]!, lines: [{ slug: 'tapered-chino-trousers', size: '32', color: 'Sand', qty: 1 }, { slug: 'heavyweight-pocket-tee', size: 'M', color: 'Olive', qty: 2 }], status: 'DELIVERED' },
    { daysAgo: 8, person: P[0]!, lines: [{ slug: 'essential-crew-tee', size: 'M', color: 'Black', qty: 2 }], status: 'DELIVERED', mine: true },
    { daysAgo: 6, person: P[1]!, lines: [{ slug: 'classic-bomber-jacket', size: 'L', color: 'Black', qty: 1 }], status: 'SHIPPED' },
    { daysAgo: 4, person: P[2]!, lines: [{ slug: 'everyday-hoodie', size: 'M', color: 'Black', qty: 1 }, { slug: 'essential-crew-tee', size: 'M', color: 'Navy', qty: 1 }], coupon: 'FLAT200', status: 'SHIPPED' },
    { daysAgo: 3, person: P[3]!, lines: [{ slug: 'straight-fit-jeans', size: '34', color: 'Indigo', qty: 2 }], status: 'PROCESSING' },
    { daysAgo: 2, person: P[4]!, lines: [{ slug: 'heavyweight-pocket-tee', size: 'L', color: 'Sand', qty: 1 }], status: 'PROCESSING' },
    { daysAgo: 1, person: P[5]!, lines: [{ slug: 'oxford-button-down-shirt', size: 'L', color: 'Navy', qty: 1 }], status: 'PAID' },
    { daysAgo: 0, person: P[6]!, lines: [{ slug: 'arctic-puffer-jacket', size: 'M', color: 'Olive', qty: 1 }, { slug: 'essentials-leather-belt', size: 'Free Size', color: 'Black', qty: 1 }], status: 'PAID' },
  ];
  let made = 0;
  const couriers = ['Delhivery', 'Blue Dart', 'DTDC'];
  for (const o of plan) {
    const orderNumber = await placePaidOrder({ ...o, ...(o.mine ? { userId: customer.id, email: DEMO_CUSTOMER } : {}) });
    if (!orderNumber) continue;
    made++;
    // Move it along the real status flow.
    const steps = (['PROCESSING', 'SHIPPED', 'DELIVERED'] as const).slice(0, ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].indexOf(o.status));
    let from: 'PAID' | 'PROCESSING' | 'SHIPPED' = 'PAID';
    if (admin) {
      for (const to of steps) {
        const r = await adminChangeOrderStatus(admin, {
          orderNumber,
          from,
          to,
          ...(to === 'SHIPPED' ? { courierName: couriers[made % couriers.length], trackingNumber: `DEMO${String(100000 + made * 7919).slice(0, 6)}IN` } : {}),
        });
        if (!r.ok) break;
        if (to !== 'DELIVERED') from = to;
      }
    }
    // Spread the orders over the last few weeks (demo only: in real life these times come from the events).
    const placed = new Date(Date.now() - o.daysAgo * DAY - 3 * 3_600_000);
    const paid = new Date(placed.getTime() + 4 * 60_000);
    const ord = await db.order.findUniqueOrThrow({ where: { orderNumber }, select: { id: true, shippedAt: true, deliveredAt: true } });
    await db.order.update({
      where: { id: ord.id },
      data: {
        placedAt: placed,
        paidAt: paid,
        expiresAt: new Date(placed.getTime() + 30 * 60_000),
        ...(ord.shippedAt ? { shippedAt: new Date(paid.getTime() + 1.2 * DAY) } : {}),
        ...(ord.deliveredAt ? { deliveredAt: new Date(paid.getTime() + 4 * DAY) } : {}),
      },
    });
    await db.payment.updateMany({ where: { orderId: ord.id }, data: { capturedAt: paid } });
    await db.invoice.updateMany({ where: { orderId: ord.id }, data: { issuedAt: paid } });
  }
  return made;
}

async function main() {
  console.log('Adding demo data to your local database…');
  await settings();
  await pincodes();
  await category('jackets', 'Jackets', null, 1);
  await category('bombers', 'Bombers', 'jackets', 1);
  await category('puffers', 'Puffers', 'jackets', 2);
  await category('hoodies', 'Hoodies', null, 2);
  await category('t-shirts', 'T-shirts', null, 3);
  await category('shirts', 'Shirts', null, 4);
  await category('bottoms', 'Bottoms', null, 5);
  await category('jeans', 'Jeans', 'bottoms', 1);
  await category('trousers', 'Trousers', 'bottoms', 2);
  await category('accessories', 'Accessories', null, 6);
  const made = await products();
  await coupons();
  await accounts();
  const orders = await demoOrders();
  console.log(`Done: ${made} new products, ${orders} demo orders, coupons, pincodes and settings.`);
  console.log(`Demo logins: ${DEMO_CUSTOMER} (customer) and ${DEMO_STAFF} (staff). The password is DEMO_PASSWORD in scripts/demo-data.ts.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
