// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// SMS provider contract + a generic HTTP provider driven by a tiny per-vendor descriptor (build request, parse response).
import { toLocalIran } from './phone';

export type ErrorClass = 'retryable' | 'permanent' | 'fatal';

/** retryable: timeout/5xx/rate limit. permanent: this message can never succeed. fatal: configuration/credit - pause the campaign. */
export class SmsError extends Error {
  constructor(
    message: string,
    public readonly errorClass: ErrorClass,
    public readonly code?: string | number,
  ) {
    super(message);
    this.name = 'SmsError';
  }
}

export interface SendOptions {
  sender?: string;
  /** our message row id; used for provider-side de-duplication where the vendor supports it */
  clientRef: string;
}
export interface SendReceipt {
  providerMessageId: string;
}
export interface DeliveryEvent {
  providerMessageId: string;
  status: 'sent' | 'delivered' | 'failed';
  at: number;
  errorCode?: string;
}
export interface WebhookRequest {
  headers: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
}

export interface SmsProvider {
  readonly id: string;
  /** true when a retry with the same clientRef cannot double-send */
  readonly supportsClientRef: boolean;
  /** to: E.164. Throws SmsError. */
  send(to: string, text: string, opts: SendOptions): Promise<SendReceipt>;
  parseDeliveryWebhook?(req: WebhookRequest): DeliveryEvent[];
}

export type Config = Record<string, string | undefined>;

export interface HttpRequestSpec {
  url: string;
  method: 'POST';
  headers: Record<string, string>;
  body: string;
}
export type Parsed = { ok: true; id: string } | { ok: false; errorClass: ErrorClass; code?: string | number; message: string };

export interface Descriptor {
  id: string;
  supportsClientRef: boolean;
  /** how the phone number is handed to the vendor */
  phone: 'e164' | 'local-ir' | 'ir-no-zero';
  /** names of config keys that must be present, e.g. ['apiKey'] */
  required: string[];
  build(input: { to: string; text: string; sender?: string; clientRef: string }, cfg: Config): HttpRequestSpec;
  parse(httpStatus: number, bodyText: string): Parsed;
  parseDeliveryWebhook?(req: WebhookRequest): DeliveryEvent[];
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ status: number; text(): Promise<string> }>;

export function formatPhone(e164: string, how: Descriptor['phone']): string {
  if (how === 'e164') return e164;
  const local = toLocalIran(e164);
  return how === 'local-ir' ? local : local.replace(/^0/, '');
}

export function form(data: Record<string, string | undefined>): string {
  return Object.entries(data)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v as string)}`)
    .join('&');
}

export function tryJson(text: string): any | null {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** First value found anywhere in a JSON tree, honouring the priority order of `keys` (case-insensitive). */
export function deepFind(node: unknown, keys: string[]): unknown {
  const walk = (n: unknown, want: string): unknown => {
    if (n && typeof n === 'object') {
      for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
        if (k.toLowerCase() === want && v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0)) return Array.isArray(v) ? v[0] : v;
      }
      for (const v of Object.values(n as Record<string, unknown>)) {
        const r = walk(v, want);
        if (r !== undefined) return r;
      }
    }
    return undefined;
  };
  for (const k of keys) {
    const r = walk(node, k.toLowerCase());
    if (r !== undefined) return r;
  }
  return undefined;
}

export class HttpSmsProvider implements SmsProvider {
  readonly id: string;
  readonly supportsClientRef: boolean;
  parseDeliveryWebhook?: (req: WebhookRequest) => DeliveryEvent[];

  constructor(
    private readonly d: Descriptor,
    private readonly cfg: Config,
    private readonly opts: { fetch?: FetchLike; timeoutMs?: number } = {},
  ) {
    this.id = d.id;
    this.supportsClientRef = d.supportsClientRef;
    const missing = d.required.filter((k) => !cfg[k]);
    if (missing.length) throw new SmsError(`${d.id}: missing configuration ${missing.join(', ')}`, 'fatal', 'config');
    if (d.parseDeliveryWebhook) this.parseDeliveryWebhook = d.parseDeliveryWebhook.bind(d);
  }

  async send(to: string, text: string, o: SendOptions): Promise<SendReceipt> {
    const f = this.opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
    const phone = formatPhone(to, this.cfg.phoneFormat ? (this.cfg.phoneFormat as Descriptor['phone']) : this.d.phone);
    const req = this.d.build({ to: phone, text, sender: o.sender ?? this.cfg.sender, clientRef: o.clientRef }, this.cfg);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), this.opts.timeoutMs ?? 15000);
    let status = 0;
    let body = '';
    try {
      const res = await f(req.url, { method: req.method, headers: req.headers, body: req.body, signal: ctl.signal });
      status = res.status;
      body = await res.text();
    } catch (e) {
      // never include the URL: some vendors put the API key in the path
      throw new SmsError(`${this.d.id}: network error (${(e as Error).name})`, 'retryable', 'network');
    } finally {
      clearTimeout(timer);
    }
    const p = this.d.parse(status, body);
    if (p.ok) return { providerMessageId: p.id };
    throw new SmsError(`${this.d.id}: ${p.message}`, p.errorClass, p.code);
  }
}

/** Default HTTP-level classification used by descriptors when the body gives no better information. */
export function classifyHttp(status: number): ErrorClass {
  if (status === 401 || status === 403) return 'fatal';
  if (status === 429 || status >= 500 || status === 0) return 'retryable';
  if (status >= 400) return 'permanent';
  return 'retryable';
}
