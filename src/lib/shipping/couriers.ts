// Tracking links for the couriers we're likely to use. Unknown couriers show the number only.

const COURIERS: { match: RegExp; name: string; url: (n: string) => string }[] = [
  { match: /delhivery/i, name: 'Delhivery', url: (n) => `https://www.delhivery.com/track-v2/package/${n}` },
  { match: /blue ?dart/i, name: 'Blue Dart', url: (n) => `https://www.bluedart.com/web/guest/trackdartresult?trackFor=0&trackNo=${n}` },
  { match: /dtdc/i, name: 'DTDC', url: (n) => `https://www.dtdc.in/trace.asp?strCnno=${n}` },
  { match: /india ?post|speed ?post/i, name: 'India Post', url: () => 'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx' },
  { match: /ecom ?express/i, name: 'Ecom Express', url: (n) => `https://ecomexpress.in/tracking/?awb_field=${n}` },
  { match: /xpressbees/i, name: 'Xpressbees', url: (n) => `https://www.xpressbees.com/shipment/tracking?awbNo=${n}` },
  { match: /shiprocket/i, name: 'Shiprocket', url: (n) => `https://shiprocket.co/tracking/${n}` },
];

/** A tracking link for a courier and AWB number, or null when we don't know the courier. */
export function trackingLink(courier: string | null | undefined, trackingNumber: string | null | undefined): { name: string; url: string } | null {
  if (!courier || !trackingNumber) return null;
  const number = trackingNumber.trim();
  if (!/^[A-Za-z0-9-]{4,40}$/.test(number)) return null; // never put odd characters into a URL
  const c = COURIERS.find((x) => x.match.test(courier));
  return c ? { name: c.name, url: c.url(encodeURIComponent(number)) } : null;
}
