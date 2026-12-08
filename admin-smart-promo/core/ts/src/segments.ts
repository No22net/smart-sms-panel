// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// SMS encoding / segment estimator. GSM-7: 160 (153 multipart). Anything else (all Persian/Arabic, emoji): UCS-2 70 (67).
const GSM7_BASIC = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM7_EXT = '^{}\\[~]|€\f';

export interface SegmentInfo {
  encoding: 'GSM-7' | 'UCS-2';
  units: number;
  segments: number;
  singleLimit: number;
  multipartLimit: number;
  unitsLeftInLastSegment: number;
}

export function analyse(text: string): SegmentInfo {
  const gsm = [...text].every((c) => GSM7_BASIC.includes(c) || GSM7_EXT.includes(c));
  let encoding: SegmentInfo['encoding'];
  let units: number;
  let single: number;
  let multi: number;
  if (gsm) {
    encoding = 'GSM-7';
    units = [...text].reduce((n, c) => n + (GSM7_EXT.includes(c) ? 2 : 1), 0);
    single = 160;
    multi = 153;
  } else {
    encoding = 'UCS-2';
    units = text.length; // JS length = UTF-16 code units (emoji = 2)
    single = 70;
    multi = 67;
  }
  const segments = units === 0 ? 0 : units <= single ? 1 : Math.ceil(units / multi);
  return {
    encoding,
    units,
    segments,
    singleLimit: single,
    multipartLimit: multi,
    unitsLeftInLastSegment: segments === 0 ? 0 : segments === 1 ? single - units : segments * multi - units,
  };
}

export function estimateCost(text: string, recipients: number, costPerSegment: number): number {
  return Math.round(analyse(text).segments * costPerSegment * recipients * 100) / 100;
}
