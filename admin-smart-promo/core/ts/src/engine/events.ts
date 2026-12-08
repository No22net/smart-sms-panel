// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Tiny in-process event bus. Modules talk through events, never by calling each other directly.
export type PromoEvent =
  | { type: 'order.paid'; customerId: string | null; orderId: string; total: number; at: number }
  | { type: 'order.failed' | 'order.cancelled'; orderId: string; at: number }
  | { type: 'cart.changed'; customerId: string; cartId: string; at: number }
  | { type: 'coupon.redeemed'; couponId: string; orderId: string; at: number }
  | { type: 'sms.delivered' | 'sms.failed'; messageId: string; at: number };

type Handler<E extends PromoEvent> = (e: E) => Promise<void> | void;

export class Bus {
  private handlers = new Map<string, Array<Handler<any>>>();
  on<T extends PromoEvent['type']>(type: T, h: Handler<Extract<PromoEvent, { type: T }>>): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), h]);
  }
  /** A failing handler never breaks the host request or the other handlers. */
  async emit(e: PromoEvent, onError?: (err: unknown, e: PromoEvent) => void): Promise<void> {
    for (const h of this.handlers.get(e.type) ?? []) {
      try {
        await h(e);
      } catch (err) {
        onError?.(err, e);
      }
    }
  }
}
