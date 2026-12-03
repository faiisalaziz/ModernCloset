// Choices for the coupon form: categories in tree order and products that aren't archived.
import { db } from '@/lib/db';
import { listCategoryOptions } from '@/server/catalog/categories';

export async function couponFormOptions() {
  const [categories, products] = await Promise.all([
    listCategoryOptions(),
    db.product.findMany({ where: { status: { not: 'ARCHIVED' } }, orderBy: { name: 'asc' }, select: { id: true, name: true, status: true }, take: 2000 }),
  ]);
  return {
    categories: categories.map((c) => ({ value: c.id, label: c.label })),
    products: products.map((p) => ({ value: p.id, label: p.status === 'DRAFT' ? `${p.name} (draft)` : p.name })),
  };
}
