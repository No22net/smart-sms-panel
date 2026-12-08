// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Melipayamak REST. Source: melipayamak.com/api/sendsimplesms2 (official docs): POST https://rest.payamak-panel.com/api/SendSMS/SendSMS
// form fields username, password, to, from, text, isFlash. Return is the recId (a number) or a documented error code:
// 0 bad credentials, 2 no credit, 3 daily limit, 4 volume limit, 5 invalid sender, 6 maintenance, 7 filtered word, 9 public lines
// not allowed via web service, 10 user inactive, 11 not sent, 12 documents incomplete, 14 text contains a link,
// 15 multi-recipient without opt-out text, 35 number on the telecom blacklist, 108/109/110 (negative in the REST reply) IP / ApiKey policy.
import { classifyHttp, form, tryJson, type Descriptor, type ErrorClass, type Parsed } from '../provider';

const CLASS: Record<string, ErrorClass> = {
  '0': 'fatal', '2': 'fatal', '3': 'fatal', '4': 'fatal', '5': 'fatal', '6': 'retryable', '7': 'permanent', '9': 'fatal',
  '10': 'fatal', '11': 'retryable', '12': 'fatal', '14': 'permanent', '15': 'permanent', '35': 'permanent',
  '108': 'fatal', '109': 'fatal', '110': 'fatal',
};

export const melipayamak: Descriptor = {
  id: 'melipayamak',
  supportsClientRef: false,
  phone: 'local-ir',
  required: ['username', 'password', 'sender'],
  build({ to, text, sender }, cfg) {
    return {
      url: cfg.baseUrl ?? 'https://rest.payamak-panel.com/api/SendSMS/SendSMS',
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: form({ username: cfg.username, password: cfg.password, to, from: sender, text, isFlash: 'false' }),
    };
  },
  parse(httpStatus, bodyText): Parsed {
    const j = tryJson(bodyText);
    const raw = String(j && typeof j === 'object' ? (j.Value ?? j.value ?? '') : bodyText).trim().replace(/^"|"$/g, '');
    if (/^-?\d+$/.test(raw)) {
      const key = raw.replace(/^-/, '');
      if (CLASS[key] !== undefined && key.length <= 3) {
        return { ok: false, errorClass: CLASS[key] as ErrorClass, code: Number(raw), message: `rejected (code ${raw})` };
      }
      const ret = j?.RetStatus;
      if (ret === undefined || ret === 1) return { ok: true, id: raw };
    }
    return { ok: false, errorClass: classifyHttp(httpStatus), code: raw || httpStatus, message: 'unrecognised reply' };
  },
};
