import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/server/auth/session';
import { EMPTY_COUPON_FORM } from '@/server/coupons/admin';
import { couponFormOptions } from '@/server/coupons/options';
import { PageHeader } from '../../PageHeader';
import { CouponForm } from '../CouponForm';

export const metadata: Metadata = { title: 'New coupon' };

export default async function NewCouponPage() {
  await requirePermission('coupons.manage', { redirect: true });
  const options = await couponFormOptions();
  return (
    <>
      <p style={{ margin: '0 0 8px' }}>
        <Link href="/admin/coupons" style={{ fontSize: 14, textDecoration: 'underline' }}>
          ← Coupons
        </Link>
      </p>
      <PageHeader title="New coupon" />
      <CouponForm initial={EMPTY_COUPON_FORM} categories={options.categories} products={options.products} />
    </>
  );
}
