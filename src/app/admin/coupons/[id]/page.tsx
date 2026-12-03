import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/server/auth/session';
import { getCouponForm } from '@/server/coupons/admin';
import { couponFormOptions } from '@/server/coupons/options';
import { db } from '@/lib/db';
import { PageHeader } from '../../PageHeader';
import { CouponForm } from '../CouponForm';

export const metadata: Metadata = { title: 'Coupon' };

export default async function EditCouponPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('coupons.manage', { redirect: true });
  const { id } = await params;
  const data = /^[a-z0-9]{1,40}$/i.test(id) ? await getCouponForm(id) : null;
  if (!data || data.coupon.archivedAt) notFound();
  const [options, reserved] = await Promise.all([couponFormOptions(), db.order.count({ where: { couponId: id, status: 'PENDING', expiresAt: { gt: new Date() } } })]);
  return (
    <>
      <p style={{ margin: '0 0 8px' }}>
        <Link href="/admin/coupons" style={{ fontSize: 14, textDecoration: 'underline' }}>
          ← Coupons
        </Link>
      </p>
      <PageHeader title={data.coupon.code} description="Changes apply to bags from their next check; orders already placed keep their discount." />
      <CouponForm
        id={id}
        updatedAt={data.coupon.updatedAt.toISOString()}
        initial={data.values}
        categories={options.categories}
        products={options.products}
        usage={{ used: data.coupon._count.redemptions, reserved, orders: data.coupon._count.orders }}
      />
    </>
  );
}
