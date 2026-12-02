/** Public site address, used for canonical URLs and structured data. */
export function siteUrl(): string {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');
}
