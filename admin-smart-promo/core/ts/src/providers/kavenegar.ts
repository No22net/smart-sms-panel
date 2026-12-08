// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Kavenegar. Source: Kavenegar's official SDKs (kavenegar-python/-node/-php): POST https://api.kavenegar.com/v1/{apikey}/sms/send.json,
// fields receptor, message, sender, localid; JSON reply { return: { status, message }, entries: [{ messageid, status, ... }] }.
// The status->class table below follows Kavenegar's published return codes as understood when this adapter was written.
// Unknown codes are `retryable` (the engine caps attempts). Re-check against https://kavenegar.com/rest.html before go-live.
import { classifyHttp, form, tryJson, type Descriptor, type ErrorClass, type Parsed } from '../provider';

const CLASS: Record<number, ErrorClass> = {
  400: 'permanent', 401: 'fatal', 403: 'fatal', 405: 'permanent', 406: 'permanent', 407: 'fatal',
  409: 'retryable', 411: 'permanent', 412: 'fatal', 413: 'permanent', 414: 'permanent', 415: 'permanent',
  416: 'fatal', 417: 'permanent', 418: 'fatal', 422: 'permanent', 451: 'retryable', 500: 'retryable',
};

export const kavenegar: Descriptor = {
  id: 'kavenegar',
  supportsClientRef: true, // `localid`
  phone: 'local-ir',
  required: ['apiKey'],
  build({ to, text, sender, clientRef }, cfg) {
    return {
      url: `https://api.kavenegar.com/v1/${encodeURIComponent(cfg.apiKey as string)}/sms/send.json`,
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form({ receptor: to, message: text, sender, localid: clientRef }),
    };
  },
  parse(httpStatus, bodyText): Parsed {
    const j = tryJson(bodyText);
    const rs: number | undefined = j?.return?.status;
    if (rs === 200) {
      const e = Array.isArray(j.entries) ? j.entries[0] : j.entries;
      const id = e?.messageid ?? e?.messageId;
      if (id === undefined) return { ok: false, errorClass: 'retryable', message: 'accepted but no message id in reply' };
      return { ok: true, id: String(id) };
    }
    const code = rs ?? httpStatus;
    return { ok: false, errorClass: CLASS[code] ?? classifyHttp(httpStatus), code, message: `rejected (code ${code})` };
  },
};
