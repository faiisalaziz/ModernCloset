export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Same key → the provider sends it once, even if we retry after a timeout. */
  idempotencyKey?: string;
  replyTo?: string;
};

export type SendResult = { id?: string } | void;

// Every email goes through this interface: the console logger (development), Resend (production)
// or a capturing fake (tests). Code that sends email never calls a provider directly; it queues
// through src/server/email/outbox.ts.
export interface EmailService {
  send(message: EmailMessage): Promise<SendResult>;
}

/** A provider failure. `permanent` = retrying can't help (e.g. the address is invalid). */
export class EmailSendError extends Error {
  constructor(
    message: string,
    public permanent = false,
  ) {
    super(message);
    this.name = 'EmailSendError';
  }
}
