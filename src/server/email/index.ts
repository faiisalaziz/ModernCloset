import { ResendEmailService } from './resend';
import { EmailSendError, type EmailMessage, type EmailService } from './types';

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
  // End-to-end tests: write each email as a JSON line to a file the tests read. Never on deployed servers.
  if (env.EMAIL_PROVIDER === 'capture' && env.EMAIL_CAPTURE_FILE && !env.APP_ENV) {
    return new CaptureEmailService(env.EMAIL_CAPTURE_FILE);
  }
  if ((env.EMAIL_PROVIDER ?? 'console') === 'resend') {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      console.error('[email] EMAIL_PROVIDER=resend but RESEND_API_KEY or EMAIL_FROM is missing.');
      return env.NODE_ENV === 'production' ? new NoProviderEmailService() : new ConsoleEmailService();
    }
    return new ResendEmailService({ apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM, replyTo: env.EMAIL_REPLY_TO || undefined });
  }
  // Production without a provider: never print emails (they carry password-reset and verification links,
  // which anyone with log access could use). Fail instead, so the outbox retries and Admin › Emails shows it.
  if (env.NODE_ENV === 'production') return new NoProviderEmailService();
  return new ConsoleEmailService();
}

/** Test-only: appends {to, subject, text, html} per email to a file (one JSON object per line). */
export class CaptureEmailService implements EmailService {
  constructor(private file: string) {}
  async send(message: EmailMessage) {
    const { appendFile } = await import('node:fs/promises');
    await appendFile(this.file, `${JSON.stringify({ to: message.to, subject: message.subject, text: message.text, html: message.html ?? null, at: new Date().toISOString() })}
`);
    return { id: `capture-${Date.now()}` };
  }
}

/** Production with no working provider: refuses to send and logs only that it refused (no address, no body). */
export class NoProviderEmailService implements EmailService {
  async send(): Promise<never> {
    console.error('[email] no email provider configured in production: set EMAIL_PROVIDER=resend, RESEND_API_KEY and EMAIL_FROM.');
    throw new EmailSendError('No email provider configured.');
  }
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
