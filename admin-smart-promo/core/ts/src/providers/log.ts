// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Default provider: sends NOTHING. Records messages in memory (and calls an optional sink) so campaigns can be tested safely.
import { maskPhone } from '../phone';
import type { SendOptions, SendReceipt, SmsProvider } from '../provider';

export interface LoggedSms {
  to: string;
  text: string;
  clientRef: string;
  at: number;
}

export class LogProvider implements SmsProvider {
  readonly id = 'log';
  readonly supportsClientRef = true;
  readonly sent: LoggedSms[] = [];
  constructor(private readonly sink?: (m: LoggedSms) => void) {}

  async send(to: string, text: string, o: SendOptions): Promise<SendReceipt> {
    const m = { to, text, clientRef: o.clientRef, at: Date.now() };
    this.sent.push(m);
    this.sink?.(m);
    if (!this.sink) console.log(`[promo:log-sms] to=${maskPhone(to)} ref=${o.clientRef} chars=${text.length}`);
    return { providerMessageId: `log-${o.clientRef}` };
  }
}
