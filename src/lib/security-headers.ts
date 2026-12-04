// Security headers for every response (applied in next.config.ts). Pure, so the exact policy is tested.
//
// CSP: an allowlist of origins. Scripts still allow 'unsafe-inline' because Next.js inlines its boot
// scripts and a per-request nonce would make every page dynamic (no static/ISR pages). The policy's value
// is in what it shuts: other script origins, plugins, <base> hijacking, posting forms elsewhere, being
// framed (clickjacking), and data being sent to unknown hosts.
//
// Outside origins, and why:
//   checkout.razorpay.com  Razorpay Checkout script and its frame
//   api.razorpay.com       Razorpay Checkout frame and API calls
//   lumberjack.razorpay.com Razorpay Checkout's own telemetry (its docs list it)
//   cdn.razorpay.com       Razorpay Checkout's fraud-check script and logos
//   res.cloudinary.com     product, category and return photos
//   api.cloudinary.com     signed uploads straight from the admin's / customer's browser
//   accounts.google.com    "Continue with Google" (the sign-in form redirects there)

/** `https`: the site is served over HTTPS (APP_URL). Only then is upgrade-insecure-requests sent: on a plain-HTTP
 * local production build it would send the browser to https://localhost and break every asset. */
export type HeaderOptions = {
  production: boolean;
  https?: boolean;
  /** End-to-end tests only: the fake Cloudinary the browser uploads to (never set on deployed servers). */
  testUploadOrigin?: string;
};

export function contentSecurityPolicy({ production, https = production, testUploadOrigin }: HeaderOptions): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    // Development needs eval for React's debugging and Fast Refresh.
    'script-src': ["'self'", "'unsafe-inline'", ...(production ? [] : ["'unsafe-eval'"]), 'https://checkout.razorpay.com', 'https://cdn.razorpay.com'],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com', 'https://cdn.razorpay.com'],
    'font-src': ["'self'", 'data:'],
    'connect-src': [
      "'self'",
      'https://api.cloudinary.com',
      'https://api.razorpay.com',
      'https://lumberjack.razorpay.com',
      ...(testUploadOrigin ? [testUploadOrigin] : []),
      ...(production ? [] : ['ws:', 'wss:']), // dev server hot reload
    ],
    'frame-src': ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'media-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'", 'https://accounts.google.com'],
    'frame-ancestors': ["'none'"],
  };
  const parts = Object.entries(directives).map(([k, v]) => `${k} ${v.join(' ')}`);
  if (production && https) parts.push('upgrade-insecure-requests');
  return parts.join('; ');
}

export function securityHeaders(opts: HeaderOptions): { key: string; value: string }[] {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(opts) },
    // Old browsers that ignore frame-ancestors.
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // No Cross-Origin-Opener-Policy: with it Chrome moves the page to a new process mid-load, which breaks
    // Lighthouse / PageSpeed Insights measurements (NO_NAVSTART). External links already use rel="noopener".
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), usb=(), payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com")' },
    ...(opts.production && opts.https !== false ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }] : []),
  ];
}
