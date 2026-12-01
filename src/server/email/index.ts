import type { EmailMessage, EmailService } from './types';

export type { EmailMessage, EmailService };

/** Development implementation: prints emails (including their links) to the server log. */
export class ConsoleEmailService implements EmailService {
  async send(message: EmailMessage) {
    console.info(
      ['', '──────── EMAIL ────────', `To: ${message.to}`, `Subject: ${message.subject}`, '', message.text, '───────────────────────', ''].join(
        '\n',
      ),
    );
  }
}

let current: EmailService = new ConsoleEmailService();

export function getEmailService(): EmailService {
  return current;
}

/** Swap the implementation (a real provider later, or a capturing fake in tests). */
export function setEmailService(service: EmailService) {
  current = service;
}
