export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html?: string;
};

// Every email goes through this interface, so the console logger can later be swapped
// for a real provider without touching the code that sends emails.
export interface EmailService {
  send(message: EmailMessage): Promise<void>;
}
