// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// SMS.ir. Source: the official SMS.ir Python package (smsir-python, github.com/IPeCompany/SmsPanelV2.Python): POST https://api.sms.ir/v1/send/bulk,
// header X-API-KEY, JSON { lineNumber, MessageText, Mobiles: [..] }. Reply: { status: 1 on success, message, data: { packId, messageIds, cost } }.
// Mobiles are sent in local format (09...). If your line expects another format set phoneFormat=ir-no-zero (SMS_PHONE_FORMAT).
// status 10-14 are treated as account/key problems (fatal) per SMS.ir's published table; verify before go-live. Unknown = retryable.
import { classifyHttp, deepFind, tryJson, type Descriptor, type ErrorClass, type Parsed } from '../provider';

const CLASS: Record<number, ErrorClass> = { 10: 'fatal', 11: 'fatal', 12: 'fatal', 13: 'fatal', 14: 'fatal', 20: 'fatal', 101: 'permanent', 102: 'permanent' };

export const smsir: Descriptor = {
  id: 'smsir',
  supportsClientRef: false,
  phone: 'local-ir',
  required: ['apiKey', 'sender'],
  build({ to, text, sender }, cfg) {
    const line = /^\d+$/.test(sender ?? '') ? Number(sender) : sender;
    return {
      url: `${cfg.baseUrl ?? 'https://api.sms.ir'}/v1/send/bulk`,
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', 'X-API-KEY': cfg.apiKey as string },
      body: JSON.stringify({ lineNumber: line, MessageText: text, Mobiles: [to] }),
    };
  },
  parse(httpStatus, bodyText): Parsed {
    const j = tryJson(bodyText);
    const status = typeof j?.status === 'number' ? j.status : undefined;
    if (status === 1 && httpStatus < 300) {
      const id = deepFind(j?.data, ['messageIds', 'packId']);
      return { ok: true, id: id !== undefined ? String(id) : 'accepted' };
    }
    const code = status ?? httpStatus;
    return { ok: false, errorClass: (status !== undefined ? CLASS[status] : undefined) ?? classifyHttp(httpStatus), code, message: String(j?.message ?? 'rejected').slice(0, 120) };
  },
};
