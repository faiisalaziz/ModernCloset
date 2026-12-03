// Structured data as <script type="application/ld+json">. Escapes "<" (and the two line separators JSON
// allows but scripts don't) so text such as a product name containing "</script>" can never close the tag.

const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c').replaceAll(LS, '\\u2028').replaceAll(PS, '\\u2029');
}

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(data) }} />;
}
