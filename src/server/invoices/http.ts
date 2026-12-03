// Sends an order's GST invoice as a PDF download. Callers decide who may see the order first.
import { loadInvoice } from './data';
import { renderInvoicePdf } from './pdf';

export async function invoicePdfResponse(orderId: string): Promise<Response> {
  const inv = await loadInvoice(orderId);
  if (!inv) return Response.json({ error: 'This order has no invoice yet (it is issued once the payment is confirmed).' }, { status: 404 });
  const pdf = await renderInvoicePdf(inv);
  const file = `Invoice-${inv.invoiceNumber.replace(/[^A-Za-z0-9-]/g, '-')}.pdf`;
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
}
