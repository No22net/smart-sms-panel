// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Ghasedak (v1 web service). Source: Ghasedak's official Python SDK (ghasedak_sms 1.0.1): POST
// https://gateway.ghasedak.me/Rest/api/v1/WebService/SendSingleSMS, header `ApiKey`, JSON { LineNumber, Receptor, Message, Udh }.
// The SDK leaves ClientReferenceId commented out for single sends, so it is OFF by default (set clientRef=true to send it,
// after checking your account accepts it). The reply is parsed tolerantly (isSuccess/statusCode, first messageId found).
import { classifyHttp, deepFind, tryJson, type Descriptor, type Parsed } from '../provider';

export const ghasedak: Descriptor = {
  id: 'ghasedak',
  supportsClientRef: false,
  phone: 'local-ir',
  required: ['apiKey', 'sender'],
  build({ to, text, sender, clientRef }, cfg) {
    const body: Record<string, unknown> = { LineNumber: sender, Receptor: to, Message: text, Udh: false };
    if (cfg.clientRef === 'true') body.ClientReferenceId = clientRef;
    return {
      url: `${cfg.baseUrl ?? 'https://gateway.ghasedak.me'}/Rest/api/v1/WebService/SendSingleSMS`,
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ApiKey: cfg.apiKey as string },
      body: JSON.stringify(body),
    };
  },
  parse(httpStatus, bodyText): Parsed {
    const j = tryJson(bodyText);
    const flag = deepFind(j, ['isSuccess']);
    const code = deepFind(j, ['statusCode']);
    const httpOk = httpStatus >= 200 && httpStatus < 300;
    const success = httpOk && (flag === true || (flag === undefined && j !== null && (code === undefined || code === 200)));
    if (success) {
      const id = deepFind(j, ['messageId', 'messageIds', 'id']);
      return { ok: true, id: id !== undefined ? String(id) : 'accepted' };
    }
    const msg = String(deepFind(j, ['message']) ?? 'rejected').slice(0, 120);
    return { ok: false, errorClass: classifyHttp(typeof code === 'number' ? code : httpStatus), code: typeof code === 'number' ? code : httpStatus, message: msg };
  },
};
