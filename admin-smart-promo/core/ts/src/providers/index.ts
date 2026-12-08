// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// Registry + env factory. Env: SMS_PROVIDER (default "log"), SMS_API_KEY, SMS_USERNAME, SMS_PASSWORD, SMS_SENDER,
// SMS_ACCOUNT_SID, SMS_AUTH_TOKEN, SMS_MESSAGING_SERVICE_SID, SMS_BASE_URL, SMS_STATUS_CALLBACK_URL, SMS_PHONE_FORMAT.
import { HttpSmsProvider, SmsError, type Config, type Descriptor, type FetchLike, type SmsProvider } from '../provider';
import { ghasedak } from './ghasedak';
import { kavenegar } from './kavenegar';
import { LogProvider } from './log';
import { melipayamak } from './melipayamak';
import { smsir } from './smsir';
import { twilio } from './twilio';

export { LogProvider, kavenegar, melipayamak, ghasedak, smsir, twilio };
export { FallbackProvider } from './fallback';

export const DESCRIPTORS: Record<string, Descriptor> = { kavenegar, melipayamak, ghasedak, smsir, twilio };

export function configFromEnv(env: Record<string, string | undefined>): Config {
  return {
    apiKey: env.SMS_API_KEY,
    username: env.SMS_USERNAME,
    password: env.SMS_PASSWORD,
    sender: env.SMS_SENDER,
    accountSid: env.SMS_ACCOUNT_SID,
    authToken: env.SMS_AUTH_TOKEN,
    messagingServiceSid: env.SMS_MESSAGING_SERVICE_SID,
    baseUrl: env.SMS_BASE_URL,
    statusCallbackUrl: env.SMS_STATUS_CALLBACK_URL,
    phoneFormat: env.SMS_PHONE_FORMAT,
  };
}

/** Nothing real is sent unless SMS_PROVIDER names a real provider AND its credentials are present. */
export function createProvider(env: Record<string, string | undefined>, opts: { fetch?: FetchLike; timeoutMs?: number } = {}): SmsProvider {
  const id = (env.SMS_PROVIDER ?? 'log').toLowerCase();
  if (id === 'log') return new LogProvider();
  const d = DESCRIPTORS[id];
  if (!d) throw new SmsError(`unknown SMS_PROVIDER "${id}" (known: log, ${Object.keys(DESCRIPTORS).join(', ')})`, 'fatal', 'config');
  return new HttpSmsProvider(d, configFromEnv(env), opts);
}
