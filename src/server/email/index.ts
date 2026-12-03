import { ResendEmailService } from './resend';
import type { EmailMessage, EmailService } from './types';

export type { EmailMessage, EmailService };
export { EmailSendError } from './types';

/** Development implementation: prints emails (including their links) to the server log. */
export class ConsoleEmailService implements EmailService {
  async send(message: EmailMessage) {
    console.info(
      ['', '──────── EMAIL ────────', `To: ${message.to}`, `Subject: ${message.subject}`, '', message.text, '───────────────────────', ''].join(
        '\n',
      ),
    );
    return { id: `console-${Date.now()}` };
  }
}

/** Which provider the environment asks for: EMAIL_PROVIDER=resend needs RESEND_API_KEY and EMAIL_FROM. */
export function emailServiceFromEnv(env: NodeJS.ProcessEnv = process.env): EmailService {
  if ((env.EMAIL_PROVIDER ?? 'console') === 'resend') {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      console.error('[email] EMAIL_PROVIDER=resend but RESEND_API_KEY or EMAIL_FROM is missing; printing emails to the log instead.');
      return new ConsoleEmailService();
    }
    return new ResendEmailService({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM, replyTo: env.EMAIL_REPLY_TO || undefined });
  }
  if (env.NODE_ENV === 'production') console.warn('[email] EMAIL_PROVIDER is not "resend": emails are only printed to the log.');
  return new ConsoleEmailService();
}

let current: EmailService | null = null;

export function getEmailService(): EmailService {
  current ??= emailServiceFromEnv();
  return current;
}

/** Swap the implementation (a capturing fake in tests). null = back to the environment's choice. */
export function setEmailService(service: EmailService | null) {
  current = service;
}
