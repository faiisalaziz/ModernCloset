// End-to-end test data shared by the fixtures and the specs. TEST-ONLY values for a throwaway database.

export const PASSWORD = 'E2e-Test-Password-2026!';

export const USERS = {
  customer: { email: 'e2e-customer@example.com', name: 'Asha Customer', role: 'CUSTOMER', password: PASSWORD },
  merger: { email: 'e2e-merger@example.com', name: 'Mehul Merge', role: 'CUSTOMER', password: PASSWORD },
  canceller: { email: 'e2e-canceller@example.com', name: 'Chitra Cancel', role: 'CUSTOMER', password: PASSWORD },
  returner: { email: 'e2e-returner@example.com', name: 'Ravi Return', role: 'CUSTOMER', password: PASSWORD },
  blocked: { email: 'e2e-blocked@example.com', name: 'Blocked Person', role: 'CUSTOMER', password: PASSWORD, blocked: true },
  staff: { email: 'e2e-staff@example.com', name: 'Sam Staff', role: 'STAFF', password: PASSWORD },
  admin: { email: 'e2e-admin@example.com', name: 'Ada Admin', role: 'ADMIN', password: PASSWORD },
} as const satisfies Record<string, { email: string; name: string; role: 'CUSTOMER' | 'STAFF' | 'ADMIN'; password: string; blocked?: boolean }>;

export const PRODUCTS = [
  {
    slug: 'e2e-crew-tee',
    name: 'E2E Crew Tee',
    category: 'tees',
    color: 'Black',
    price: 99_900,
    mrp: 129_900,
    image: '/demo/tile-tees.jpg',
    // L is sold out on purpose.
    sizes: [
      { size: 'S', stock: 200 },
      { size: 'M', stock: 200 },
      { size: 'L', stock: 0 },
    ],
  },
  {
    slug: 'e2e-oxford-shirt',
    name: 'E2E Oxford Shirt',
    category: 'shirts',
    color: 'Navy',
    price: 199_900,
    mrp: 199_900,
    image: '/demo/tile-essentials.jpg',
    sizes: [
      { size: 'M', stock: 200 },
      { size: 'L', stock: 200 },
    ],
  },
  // Three bottoms, so the homepage shows the mixed strips and the PANTS strip (a strip needs ≥ 3 products).
  { slug: 'e2e-slim-chino', name: 'E2E Slim Chino', category: 'bottoms', color: 'Navy', price: 179_900, mrp: 219_900, image: '/demo/tile-trousers.jpg', sizes: [{ size: '32', stock: 50 }] },
  { slug: 'e2e-raw-denim', name: 'E2E Raw Denim', category: 'bottoms', color: 'Black', price: 249_900, mrp: 249_900, image: '/demo/rack-jeans.jpg', sizes: [{ size: '32', stock: 50 }] },
  { slug: 'e2e-pleat-trouser', name: 'E2E Pleat Trouser', category: 'bottoms', color: 'Black', price: 229_900, mrp: 229_900, image: '/demo/tile-trousers.jpg', sizes: [{ size: '34', stock: 50 }] },
] as const;

export const PINCODES = [
  { pincode: '560001', city: 'Bengaluru', state: 'Karnataka' },
  { pincode: '400001', city: 'Mumbai', state: 'Maharashtra' },
];
/** A real-looking pincode we don't deliver to. */
export const UNSERVICEABLE_PINCODE = '799001';

export const COUPONS = [
  { code: 'E2E10', type: 'PERCENT' as const, value: 1000, description: '10% off (e2e)' },
  { code: 'E2EOLD', type: 'FLAT' as const, value: 20_000, description: 'Expired (e2e)', endsAt: new Date('2025-01-01T00:00:00Z') },
];

export const ADDRESS = { fullName: 'Asha Customer', phone: '9876543210', line1: '42 Residency Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
