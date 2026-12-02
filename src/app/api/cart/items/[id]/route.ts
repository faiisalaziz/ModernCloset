import type { NextRequest } from 'next/server';
import { removeItem, setQuantity } from '@/server/cart/cart';
import { cartRoute, readJson } from '@/server/cart/http';

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/cart/items/:id { quantity }: set the quantity of one line. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  return cartRoute(request, 'write', async (owner) => setQuantity(owner, id, await readJson(request)));
}

/** DELETE /api/cart/items/:id: remove one line. */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const { id } = await params;
  return cartRoute(request, 'write', (owner) => removeItem(owner, id));
}
