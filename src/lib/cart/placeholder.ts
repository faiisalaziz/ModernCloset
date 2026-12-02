// Placeholder until the real cart (Prompt 9). The browser only ever sends the variant id and the
// quantity: the server will look up prices itself, so nothing price-related is passed here.

export type AddToCartInput = { variantId: string; quantity: number };

export async function addToCart(input: AddToCartInput): Promise<{ ok: true; message: string }> {
  if (process.env.NODE_ENV !== 'production') console.info('[cart placeholder] addToCart', input);
  return { ok: true, message: 'Added to your bag. (The cart is coming soon.)' };
}
