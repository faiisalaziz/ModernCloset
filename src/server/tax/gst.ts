// GST for apparel. All money is integer paise, all rates integer basis points (500 = 5%).
//
// Apparel GST depends on the selling price per piece (e.g. 5% up to ₹2,500, 18% above),
// so the rate is chosen per unit, AFTER any discount on that unit. The slabs live in
// the `gst.slabs` setting so they can change without a code change.
// Confirm the current slabs with your CA.

export type GstSlab = {
  /** Highest taxable value per piece (paise) this rate applies to; null = no upper limit. */
  upToPaise: number | null;
  rateBps: number;
};

export type GstConfig = {
  slabs: GstSlab[];
  /** true when catalogue prices already include GST (usual in India: MRP is tax-inclusive). */
  pricesIncludeGst: boolean;
};

const BPS = 10_000;

/** Taxable value (excluding GST) of a price at a given rate. */
function taxableValue(pricePaise: number, rateBps: number, inclusive: boolean) {
  return inclusive ? (pricePaise * BPS) / (BPS + rateBps) : pricePaise;
}

/**
 * The GST rate for one piece sold at `unitPricePaise` (after discounts).
 * A product's `gstRateOverride`, when set, always wins.
 */
export function gstRateFor(unitPricePaise: number, config: GstConfig, overrideBps?: number | null): number {
  if (overrideBps != null) return overrideBps;
  if (!Number.isInteger(unitPricePaise) || unitPricePaise < 0) throw new Error('unitPricePaise must be a non-negative integer');

  const slabs = sortSlabs(config.slabs);
  for (const slab of slabs) {
    // For tax-inclusive prices the threshold is on the value before GST at this slab's rate.
    if (slab.upToPaise === null || taxableValue(unitPricePaise, slab.rateBps, config.pricesIncludeGst) <= slab.upToPaise) {
      return slab.rateBps;
    }
  }
  throw new Error('gst.slabs must end with an open-ended slab (upToPaise: null)');
}

/**
 * GST contained in (inclusive) or added to (exclusive) a line amount, rounded to the paisa.
 * Returns the GST amount and the line total the customer pays.
 */
export function gstForLine(lineAmountPaise: number, rateBps: number, pricesIncludeGst: boolean) {
  if (pricesIncludeGst) {
    const taxable = Math.round((lineAmountPaise * BPS) / (BPS + rateBps));
    return { gstAmount: lineAmountPaise - taxable, taxableValue: taxable, total: lineAmountPaise };
  }
  const gstAmount = Math.round((lineAmountPaise * rateBps) / BPS);
  return { gstAmount, taxableValue: lineAmountPaise, total: lineAmountPaise + gstAmount };
}

export function sortSlabs(slabs: GstSlab[]): GstSlab[] {
  return [...slabs].sort((a, b) => (a.upToPaise ?? Infinity) - (b.upToPaise ?? Infinity));
}

/**
 * Splits a GST amount for an invoice. Same state as the business (intra-state): half CGST, half SGST
 * (CGST rounded down, SGST takes the odd paisa so the parts always add up). Other state: all IGST.
 */
export function splitGst(gstAmountPaise: number, intraState: boolean) {
  if (!intraState) return { cgst: 0, sgst: 0, igst: gstAmountPaise };
  const cgst = Math.floor(gstAmountPaise / 2);
  return { cgst, sgst: gstAmountPaise - cgst, igst: 0 };
}
