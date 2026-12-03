// Every report as CSV rows (amounts in rupees with 2 decimals, days in India time).
import type { CsvCell } from '@/lib/csv';
import type { DayRange } from '@/lib/ist';
import { gstSummary, refundsReport, salesByCategory, salesByDay, salesByProduct, stockValuation, type Reconciliation } from './reports';

export const REPORTS = ['sales', 'products', 'categories', 'gst', 'refunds', 'stock'] as const;
export type ReportKey = (typeof REPORTS)[number];

export const REPORT_LABELS: Record<ReportKey, string> = {
  sales: 'Sales by day',
  products: 'By product',
  categories: 'By category',
  gst: 'GST summary',
  refunds: 'Refunds',
  stock: 'Stock valuation',
};

/** Which columns hold rupee amounts (for on-screen formatting). */
export const MONEY_COLUMNS: Record<ReportKey, number[]> = {
  sales: [2, 3, 4],
  products: [2, 3, 4],
  categories: [2, 3, 4],
  gst: [1, 2, 3, 4, 5],
  refunds: [2, 3],
  stock: [5, 6, 7, 8],
};

const rs = (paise: number | null) => (paise === null ? null : Number((paise / 100).toFixed(2)));
const pct = (bps: number) => (bps < 0 ? '' : `${bps / 100}%`);
const ist = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

function reconRows(r: Reconciliation, width: number): CsvCell[][] {
  const pad = (label: string, v: number) => [label, ...Array(width - 2).fill(null), rs(v)];
  return [
    [],
    pad('Product lines (above)', r.lines),
    pad('Shipping and other charges on these orders', r.charges),
    pad('Orders later cancelled or refunded in full (not split by product)', r.reversed),
    pad('Refunds processed in this period', -r.refunds),
    pad('Net sales', r.net),
  ];
}

export async function reportCsv(report: ReportKey, range: DayRange): Promise<{ filename: string; rows: CsvCell[][] }> {
  const stamp = report === 'stock' ? new Date().toISOString().slice(0, 10) : `${range.from}_to_${range.to}`;
  const filename = `${report}-${stamp}.csv`;
  switch (report) {
    case 'sales': {
      const days = await salesByDay(range);
      const sum = (k: 'orders' | 'gross' | 'refunds' | 'net') => days.reduce((s, d) => s + d[k], 0);
      return {
        filename,
        rows: [
          ['Date (IST)', 'Orders', 'Sales', 'Refunds', 'Net sales'],
          ...days.map((d) => [d.day, d.orders, rs(d.gross), rs(d.refunds), rs(d.net)]),
          ['Total', sum('orders'), rs(sum('gross')), rs(sum('refunds')), rs(sum('net'))],
        ],
      };
    }
    case 'products':
    case 'categories': {
      const { rows, recon } = report === 'products' ? await salesByProduct(range) : await salesByCategory(range);
      return {
        filename,
        rows: [
          [report === 'products' ? 'Product' : 'Category', 'Units', 'Sales (incl. GST)', 'Taxable value', 'GST'],
          ...rows.map((r) => [r.name, r.units, rs(r.sales), rs(r.taxable), rs(r.gst)]),
          ...reconRows(recon, 5),
        ],
      };
    }
    case 'gst': {
      const g = await gstSummary(range);
      return {
        filename,
        rows: [
          ['GST rate', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Total GST'],
          ...g.rows.map((r) => [r.rate < 0 ? r.label : pct(r.rate), rs(r.taxable), rs(r.cgst), rs(r.sgst), rs(r.igst), rs(r.gst)]),
          ['Total', rs(g.totals.taxable), rs(g.totals.cgst), rs(g.totals.sgst), rs(g.totals.igst), rs(g.totals.gst)],
          [],
          [`Invoices (paid orders): ${g.totals.orders}`],
          ['Invoice value', rs(g.totals.invoiceValue)],
          ['Refunds processed in this period (credit notes: ask your CA)', rs(g.refunds)],
        ],
      };
    }
    case 'refunds': {
      const r = await refundsReport(range);
      const by = (u: { name: string | null; email: string } | null) => (u ? (u.name ?? u.email) : 'Automatic');
      return {
        filename,
        rows: [
          ['Processed (IST)', 'Order', 'Amount', 'Order total', 'Reason', 'Issued by', 'Razorpay refund id', 'Status'],
          ...r.processed.map((x) => [x.processedAt ? ist.format(x.processedAt) : '', x.order.orderNumber, rs(x.amount), rs(x.order.grandTotal), x.reason ?? '', by(x.createdBy), x.razorpayRefundId ?? '', x.status]),
          ['Total', null, rs(r.total)],
          ...(r.open.length ? [[], ['Not processed yet (any date)'], ...r.open.map((x) => ['', x.order.orderNumber, rs(x.amount), rs(x.order.grandTotal), x.reason ?? '', by(x.createdBy), x.razorpayRefundId ?? '', x.status])] : []),
        ],
      };
    }
    case 'stock': {
      const s = await stockValuation();
      return {
        filename,
        rows: [
          ['SKU', 'Product', 'Colour', 'Size', 'Units in stock', 'Cost per piece', 'Value at cost', 'Price per piece (excl. GST)', 'Value at selling price (excl. GST)'],
          ...s.rows.map((r) => [r.sku, r.product, r.color, r.size, r.units, rs(r.costPrice), rs(r.costValue), rs(r.priceExGst), rs(r.priceValue)]),
          ['Total', null, null, null, s.totals.units, null, rs(s.totals.costValue), null, rs(s.totals.priceValue)],
          ...(s.totals.missingCost ? [[], [`${s.totals.missingCost} variant(s) have no cost price; their value at cost is left out.`]] : []),
        ],
      };
    }
  }
}
