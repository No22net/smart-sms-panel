// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Idempotent, resumable sending loop: claim (conditional UPDATE) -> send -> record. Run from the cron every minute.
import { SmsError } from '../provider';
import { allowedFromQuiet, isWithin } from '../windows';
import { getSettings, type Ctx } from './context';
import { pauseCampaign } from './campaign';

export interface TickResult {
  claimed: number;
  sent: number;
  failed: number;
  requeued: number;
  skipped: number;
  paused: string | null;
  quiet: boolean;
}

export const backoffMs = (attempts: number) => Math.min(30, 2 ** Math.max(0, attempts - 1)) * 60_000;

export async function runSenderTick(ctx: Ctx): Promise<TickResult> {
  const s = await getSettings(ctx);
  const r: TickResult = { claimed: 0, sent: 0, failed: 0, requeued: 0, skipped: 0, paused: null, quiet: false };
  const now = ctx.now();
  // quiet hours are re-checked at SEND time, not only when the campaign was scheduled
  if (!isWithin(now, allowedFromQuiet(s.tz, s.quietStart, s.quietEnd))) return { ...r, quiet: true };

  const batch = await ctx.store.claimQueued(s.batchSize, now, ctx.id());
  r.claimed = batch.length;
  const touched = new Set<string>();
  for (let i = 0; i < batch.length; i++) {
    const m = batch[i]!;
    touched.add(m.campaignId);
    const campaign = await ctx.store.getCampaign(m.campaignId);
    const consent = await ctx.store.getConsent(m.phone);
    if (consent?.status !== 'opted_in') {
      await ctx.store.skipMessage(m.id, 'no_consent_at_send_time');
      r.skipped++;
      continue;
    }
    try {
      const sender = (campaign?.config.sender as string | undefined) ?? s.sender;
      const receipt = await ctx.provider.send(m.phone, m.body, { clientRef: m.id, ...(sender ? { sender } : {}) });
      await ctx.store.markSent(m.id, receipt.providerMessageId, ctx.now());
      if (m.couponId) await ctx.store.markIssued(m.couponId);
      r.sent++;
    } catch (e) {
      const err = e instanceof SmsError ? e : new SmsError(`unexpected: ${(e as Error).message}`, 'retryable', 'unexpected');
      ctx.log('warn', 'sms send failed', { messageId: m.id, class: err.errorClass, code: err.code ?? null });
      if (err.errorClass === 'permanent' || (err.errorClass === 'retryable' && m.attempts >= s.maxAttempts)) {
        await ctx.store.failMessage(m.id, err.errorClass, err.message);
        if (m.couponId) await ctx.store.voidCoupon(m.couponId);
        r.failed++;
      } else if (err.errorClass === 'retryable') {
        await ctx.store.requeue(m.id, ctx.now() + backoffMs(m.attempts), 'retryable', err.message.slice(0, 200), true);
        r.requeued++;
      } else {
        // fatal (bad key, no credit, blocked): give this and every other claimed row back untouched and pause
        for (const rest of batch.slice(i)) {
          await ctx.store.requeue(rest.id, ctx.now(), 'fatal', err.message.slice(0, 200), false);
          r.requeued++;
        }
        for (const id of new Set(batch.slice(i).map((x) => x.campaignId))) await pauseCampaign(ctx, id, 'system', `provider fatal: ${err.message}`.slice(0, 200));
        r.paused = err.message;
        break;
      }
    }
  }
  // finish campaigns that have nothing left to send (automations stay open)
  for (const id of touched) {
    const c = await ctx.store.getCampaign(id);
    if (c && c.kind === 'campaign' && c.status === 'sending' && (await ctx.store.unfinishedCount(id)) === 0) {
      await ctx.store.transitionCampaign(id, ['sending'], 'completed', { now: ctx.now() });
    }
  }
  return r;
}

/** Rows stuck in `sending` after a crash: requeue only if the provider de-duplicates on clientRef; otherwise mark unknown. */
export async function recoverStuck(ctx: Ctx): Promise<number> {
  const s = await getSettings(ctx);
  return ctx.store.recoverStuck(ctx.now() - s.stuckMinutes * 60_000, ctx.provider.supportsClientRef);
}

export async function reconcile(ctx: Ctx): Promise<{ issued: number; voided: number }> {
  return { issued: await ctx.store.reconcileCoupons(), voided: await ctx.store.voidCouponsOfFailedMessages() };
}

/** Delivery report webhook: updates delivered/failed. Returns how many rows changed. */
export async function handleDeliveryWebhook(ctx: Ctx, req: Parameters<NonNullable<Ctx['provider']['parseDeliveryWebhook']>>[0]): Promise<number> {
  if (!ctx.provider.parseDeliveryWebhook) return 0;
  let n = 0;
  for (const ev of ctx.provider.parseDeliveryWebhook(req)) n += await ctx.store.applyDelivery(ev.providerMessageId, ev.status, ev.at, ev.errorCode);
  return n;
}
