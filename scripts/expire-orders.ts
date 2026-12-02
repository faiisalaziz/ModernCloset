// npm run orders:expire — cancels unpaid orders past their payment window and releases their stock.
// Same job as /api/cron/expire-orders, for hosts without Vercel Cron (run it every 15 minutes).
import 'dotenv/config';
import { db } from '../src/lib/db';
import { expireStaleOrders } from '../src/server/orders/release';

const released = await expireStaleOrders();
console.log(`Released ${released} expired order(s).`);
await db.$disconnect();
