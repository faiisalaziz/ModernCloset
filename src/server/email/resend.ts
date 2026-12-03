// Resend (https://resend.com/docs/api-reference/emails/send-email) with plain fetch, no SDK.
// The API key is server-only and is never logged.

import { EmailSendError, type EmailMessage, type EmailService } from './types';

const ENDPOINT = 'https://api.resend.com/emails';

export type ResendConfig = { apiKey: string; from: string; replyTo?: string };

export class ResendEmailService implements EmailService {
  constructor(
    private config: ResendConfig,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage) {
    let res: Response;
    try {
      res = await this.fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
          ...(message.idempotencyKey ? { 'Idempotency-Key': message.idempotencyKey } : {}),
        },
        body: JSON.stringify({
          from: this.config.from,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          reply_to: message.replyTo ?? this.config.replyTo,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      throw new EmailSendError(`Network error talking to Resend: ${e instanceof Error ? e.name : 'unknown'}`);
    }
    if (res.ok) {
      const body = (await res.json().catch(() => ({}))) as { id?: string };
      return { id: body.id };
    }
    const body = (await res.json().catch(() => ({}))) as { name?: string; message?: string };
    const detail = `Resend ${res.status}${body.name ? ` ${body.name}` : ''}: ${(body.message ?? res.statusText).slice(0, 300)}`;
    // 422 = this message can't be sent as it is (bad address etc.); 429 and 5xx are temporary.
    // 401/403 (bad key, unverified domain) are retried: they are fixed in the dashboard, not here.
    throw new EmailSendError(detail, res.status === 422 || res.status === 400);
  }
}
