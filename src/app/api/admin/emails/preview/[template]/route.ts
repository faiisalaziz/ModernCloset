import type { NextRequest } from 'next/server';
import { requirePermission, withApiAuth } from '@/server/auth/session';
import { renderEmail } from '@/server/email/outbox';
import { isTemplateName, TEMPLATES } from '@/server/email/templates';

// GET /api/admin/emails/preview/<template>?format=html|text
// Development only (404 in production), and only for admins (emails.manage). Uses sample data.
export const GET = withApiAuth(async (req: NextRequest, ctx: { params: Promise<{ template: string }> }) => {
  if (process.env.NODE_ENV === 'production') return new Response('Not found', { status: 404 });
  await requirePermission('emails.manage');
  const { template } = await ctx.params;
  if (!isTemplateName(template)) return new Response('Unknown template', { status: 404 });
  const { subject, html, text } = await renderEmail(template, TEMPLATES[template].sample as never);
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Email-Subject': encodeURIComponent(subject) };
  if (req.nextUrl.searchParams.get('format') === 'text') return new Response(`Subject: ${subject}\n\n${text}`, { headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(html, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
});
