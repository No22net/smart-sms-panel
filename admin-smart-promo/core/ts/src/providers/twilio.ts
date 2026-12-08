// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Twilio Programmable Messaging. Source: twilio.com/docs/sms/api/message-resource: POST
// https://api.twilio.com/2010-04-01/Accounts/{AccountSid}/Messages.json, HTTP Basic (AccountSid:AuthToken), form To, Body,
// From or MessagingServiceSid, StatusCallback. Success = 201 with { sid, status }. Errors = { code, message, status }.
// Twilio has no idempotency key on this endpoint, so supportsClientRef is false (stuck rows are never auto-requeued).
import { classifyHttp, form, tryJson, type DeliveryEvent, type Descriptor, type ErrorClass, type Parsed, type WebhookRequest } from '../provider';

const CLASS: Record<number, ErrorClass> = {
  20003: 'fatal', 20005: 'fatal', 21606: 'fatal', 21211: 'permanent', 21408: 'permanent', 21608: 'permanent', 21610: 'permanent',
  21614: 'permanent', 21612: 'permanent', 30001: 'retryable', 30002: 'fatal',
};
const b64 = (s: string) => (typeof btoa === 'function' ? btoa(s) : Buffer.from(s).toString('base64'));

export const twilio: Descriptor = {
  id: 'twilio',
  supportsClientRef: false,
  phone: 'e164',
  required: ['accountSid', 'authToken'],
  build({ to, text, sender }, cfg) {
    const from = sender ?? cfg.sender;
    const svc = cfg.messagingServiceSid;
    return {
      url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid as string)}/Messages.json`,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${b64(`${cfg.accountSid}:${cfg.authToken}`)}` },
      body: form({ To: to, Body: text, ...(svc ? { MessagingServiceSid: svc } : { From: from }), StatusCallback: cfg.statusCallbackUrl }),
    };
  },
  parse(httpStatus, bodyText): Parsed {
    const j = tryJson(bodyText);
    if (httpStatus === 201 && j?.sid) return { ok: true, id: String(j.sid) };
    const code = typeof j?.code === 'number' ? j.code : httpStatus;
    return { ok: false, errorClass: CLASS[code] ?? classifyHttp(httpStatus), code, message: String(j?.message ?? 'rejected').slice(0, 120) };
  },
  parseDeliveryWebhook(req: WebhookRequest): DeliveryEvent[] {
    const b = (req.body ?? {}) as Record<string, string>;
    const sid = b.MessageSid ?? b.SmsSid;
    const st = (b.MessageStatus ?? b.SmsStatus ?? '').toLowerCase();
    if (!sid) return [];
    const status = st === 'delivered' ? 'delivered' : st === 'failed' || st === 'undelivered' ? 'failed' : st === 'sent' ? 'sent' : null;
    return status ? [{ providerMessageId: sid, status, at: Date.now(), ...(b.ErrorCode ? { errorCode: b.ErrorCode } : {}) }] : [];
  },
};
