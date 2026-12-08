// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Provider failover: try providers in order. permanent errors are about the MESSAGE, so they are not retried elsewhere.
import { SmsError, type SendOptions, type SendReceipt, type SmsProvider } from '../provider';

export class FallbackProvider implements SmsProvider {
  readonly id: string;
  readonly supportsClientRef: boolean;
  constructor(private readonly chain: SmsProvider[]) {
    if (!chain.length) throw new Error('FallbackProvider needs at least one provider');
    this.id = `fallback(${chain.map((p) => p.id).join('>')})`;
    this.supportsClientRef = chain.every((p) => p.supportsClientRef);
  }
  async send(to: string, text: string, o: SendOptions): Promise<SendReceipt> {
    let last: SmsError | undefined;
    for (const p of this.chain) {
      try {
        return await p.send(to, text, o);
      } catch (e) {
        if (!(e instanceof SmsError)) throw e;
        if (e.errorClass === 'permanent') throw e;
        last = e;
      }
    }
    throw last as SmsError;
  }
}
