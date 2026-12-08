import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpSmsProvider, SmsError, type FetchLike } from '../src/provider';
import { createProvider, LogProvider, FallbackProvider, kavenegar, melipayamak, ghasedak, smsir, twilio } from '../src/providers/index';

function mock(status: number, body: unknown, calls: Array<{ url: string; init: any }> = []): FetchLike {
  return async (url, init) => {
    calls.push({ url, init });
    return { status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
}
const TO = '+989123456789';
const err = async (p: Promise<unknown>) => p.then(() => null, (e) => e as SmsError);

test('log provider sends nothing and is the default', async () => {
  const p = createProvider({});
  assert.ok(p instanceof LogProvider);
  const sink: string[] = [];
  const lp = new LogProvider((m) => sink.push(m.to));
  assert.deepEqual(await lp.send(TO, 'hi', { clientRef: 'm1' }), { providerMessageId: 'log-m1' });
  assert.deepEqual(sink, [TO]);
  assert.throws(() => createProvider({ SMS_PROVIDER: 'nope' }), /unknown SMS_PROVIDER/);
  assert.throws(() => createProvider({ SMS_PROVIDER: 'kavenegar' }), /missing configuration apiKey/);
});

test('kavenegar: request shape, success, error classes', async () => {
  const calls: any[] = [];
  const p = new HttpSmsProvider(kavenegar, { apiKey: 'KEY/1', sender: '10004346' }, { fetch: mock(200, { return: { status: 200, message: 'ok' }, entries: [{ messageid: 8792343, status: 1 }] }, calls) });
  assert.deepEqual(await p.send(TO, 'سلام', { clientRef: 'm1' }), { providerMessageId: '8792343' });
  assert.equal(calls[0].url, 'https://api.kavenegar.com/v1/KEY%2F1/sms/send.json');
  const body = new URLSearchParams(calls[0].init.body);
  assert.equal(body.get('receptor'), '09123456789');
  assert.equal(body.get('message'), 'سلام');
  assert.equal(body.get('sender'), '10004346');
  assert.equal(body.get('localid'), 'm1');
  assert.equal(p.supportsClientRef, true);
  const reply = (status: number) => new HttpSmsProvider(kavenegar, { apiKey: 'k' }, { fetch: mock(200, { return: { status, message: 'x' } }) });
  assert.equal((await err(reply(418).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'fatal');
  assert.equal((await err(reply(403).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'fatal');
  assert.equal((await err(reply(411).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'permanent');
  assert.equal((await err(reply(500).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'retryable');
  assert.equal((await err(reply(999).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'retryable');
  const dead = new HttpSmsProvider(kavenegar, { apiKey: 'SECRETKEY' }, { fetch: async () => { throw new Error('boom'); } });
  const e = await err(dead.send(TO, 't', { clientRef: 'm' }));
  assert.equal(e?.errorClass, 'retryable');
  assert.ok(!String(e?.message).includes('SECRETKEY'), 'api key must never appear in errors');
});

test('melipayamak: request shape, recId, documented error codes', async () => {
  const calls: any[] = [];
  const p = new HttpSmsProvider(melipayamak, { username: 'u', password: 'p', sender: '5000123' }, { fetch: mock(200, { Value: '2671635644217', RetStatus: 1, StrRetStatus: 'Ok' }, calls) });
  assert.deepEqual(await p.send(TO, 'سلام', { clientRef: 'm1' }), { providerMessageId: '2671635644217' });
  assert.equal(calls[0].url, 'https://rest.payamak-panel.com/api/SendSMS/SendSMS');
  const b = new URLSearchParams(calls[0].init.body);
  assert.deepEqual([b.get('username'), b.get('password'), b.get('to'), b.get('from'), b.get('isFlash')], ['u', 'p', '09123456789', '5000123', 'false']);
  const code = (v: string | number) => new HttpSmsProvider(melipayamak, { username: 'u', password: 'p', sender: 's' }, { fetch: mock(200, { Value: String(v), RetStatus: 1 }) });
  for (const [v, cls] of [[0, 'fatal'], [2, 'fatal'], [3, 'fatal'], [6, 'retryable'], [7, 'permanent'], [14, 'permanent'], [35, 'permanent'], [-110, 'fatal']] as const) {
    assert.equal((await err(code(v).send(TO, 't', { clientRef: 'm' })))?.errorClass, cls, `code ${v}`);
  }
  const plain = new HttpSmsProvider(melipayamak, { username: 'u', password: 'p', sender: 's' }, { fetch: mock(200, '12345678901234') });
  assert.equal((await plain.send(TO, 't', { clientRef: 'm' })).providerMessageId, '12345678901234');
});

test('ghasedak: header auth, JSON body, tolerant reply parsing', async () => {
  const calls: any[] = [];
  const reply = { isSuccess: true, statusCode: 200, message: 'ok', data: { items: [{ messageId: 987654, receptor: '09123456789' }] } };
  const p = new HttpSmsProvider(ghasedak, { apiKey: 'K', sender: '3000xxxx' }, { fetch: mock(200, reply, calls) });
  assert.deepEqual(await p.send(TO, 'hello', { clientRef: 'm1' }), { providerMessageId: '987654' });
  assert.equal(calls[0].url, 'https://gateway.ghasedak.me/Rest/api/v1/WebService/SendSingleSMS');
  assert.equal(calls[0].init.headers.ApiKey, 'K');
  assert.deepEqual(JSON.parse(calls[0].init.body), { LineNumber: '3000xxxx', Receptor: '09123456789', Message: 'hello', Udh: false });
  const withRef = new HttpSmsProvider(ghasedak, { apiKey: 'K', sender: 's', clientRef: 'true' }, { fetch: mock(200, reply, calls) });
  await withRef.send(TO, 'x', { clientRef: 'm9' });
  assert.equal(JSON.parse(calls[1].init.body).ClientReferenceId, 'm9');
  const bad = new HttpSmsProvider(ghasedak, { apiKey: 'K', sender: 's' }, { fetch: mock(200, { isSuccess: false, statusCode: 422, message: 'bad' }) });
  assert.equal((await err(bad.send(TO, 't', { clientRef: 'm' })))?.errorClass, 'permanent');
  const noauth = new HttpSmsProvider(ghasedak, { apiKey: 'K', sender: 's' }, { fetch: mock(401, { isSuccess: false, statusCode: 401, message: 'unauthorized' }) });
  assert.equal((await err(noauth.send(TO, 't', { clientRef: 'm' })))?.errorClass, 'fatal');
});

test('smsir: header auth, JSON body, status codes', async () => {
  const calls: any[] = [];
  const p = new HttpSmsProvider(smsir, { apiKey: 'K', sender: '30007732' }, { fetch: mock(200, { status: 1, message: 'موفق', data: { packId: 'pk1', messageIds: [111], cost: 1 } }, calls) });
  assert.deepEqual(await p.send(TO, 'hello', { clientRef: 'm1' }), { providerMessageId: '111' });
  assert.equal(calls[0].url, 'https://api.sms.ir/v1/send/bulk');
  assert.equal(calls[0].init.headers['X-API-KEY'], 'K');
  assert.deepEqual(JSON.parse(calls[0].init.body), { lineNumber: 30007732, MessageText: 'hello', Mobiles: ['09123456789'] });
  const st = (s: number, http = 200) => new HttpSmsProvider(smsir, { apiKey: 'K', sender: '1' }, { fetch: mock(http, { status: s, message: 'x' }) });
  assert.equal((await err(st(14).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'fatal');
  assert.equal((await err(st(0).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'retryable');
  assert.equal((await err(st(0, 401).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'fatal');
  const noZero = new HttpSmsProvider(smsir, { apiKey: 'K', sender: '1', phoneFormat: 'ir-no-zero' }, { fetch: mock(200, { status: 1, data: { packId: 1 } }, calls) });
  await noZero.send(TO, 't', { clientRef: 'm' });
  assert.deepEqual(JSON.parse(calls[1].init.body).Mobiles, ['9123456789']);
});

test('twilio: basic auth, form body, 201 sid, error codes, delivery webhook', async () => {
  const calls: any[] = [];
  const p = new HttpSmsProvider(twilio, { accountSid: 'ACxxx', authToken: 'tok', sender: '+15005550006', statusCallbackUrl: 'https://x.example/promo/sms/webhook' }, { fetch: mock(201, { sid: 'SM123', status: 'queued' }, calls) });
  assert.deepEqual(await p.send(TO, 'hi', { clientRef: 'm1' }), { providerMessageId: 'SM123' });
  assert.equal(calls[0].url, 'https://api.twilio.com/2010-04-01/Accounts/ACxxx/Messages.json');
  assert.equal(calls[0].init.headers.authorization, `Basic ${Buffer.from('ACxxx:tok').toString('base64')}`);
  const b = new URLSearchParams(calls[0].init.body);
  assert.deepEqual([b.get('To'), b.get('Body'), b.get('From'), b.get('StatusCallback')], [TO, 'hi', '+15005550006', 'https://x.example/promo/sms/webhook']);
  const svc = new HttpSmsProvider(twilio, { accountSid: 'AC', authToken: 't', messagingServiceSid: 'MG1' }, { fetch: mock(201, { sid: 'SM1' }, calls) });
  await svc.send(TO, 'hi', { clientRef: 'm' });
  const b2 = new URLSearchParams(calls[1].init.body);
  assert.equal(b2.get('MessagingServiceSid'), 'MG1');
  assert.equal(b2.get('From'), null);
  const e = (code: number, http: number) => new HttpSmsProvider(twilio, { accountSid: 'AC', authToken: 't', sender: '+1' }, { fetch: mock(http, { code, message: 'x' }) });
  assert.equal((await err(e(21211, 400).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'permanent');
  assert.equal((await err(e(20003, 401).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'fatal');
  assert.equal((await err(e(30001, 429).send(TO, 't', { clientRef: 'm' })))?.errorClass, 'retryable');
  const ev = p.parseDeliveryWebhook?.({ headers: {}, query: {}, body: { MessageSid: 'SM123', MessageStatus: 'delivered' } });
  assert.equal(ev?.[0]?.status, 'delivered');
  assert.equal(p.parseDeliveryWebhook?.({ headers: {}, query: {}, body: { MessageSid: 'SM1', MessageStatus: 'queued' } }).length, 0);
});

test('fallback provider: skips fatal/retryable failures, stops at permanent', async () => {
  const broken = new HttpSmsProvider(kavenegar, { apiKey: 'k' }, { fetch: mock(200, { return: { status: 418 } }) });
  const good = new LogProvider(() => {});
  const fb = new FallbackProvider([broken, good]);
  assert.equal((await fb.send(TO, 't', { clientRef: 'm' })).providerMessageId, 'log-m');
  const badNumber = new HttpSmsProvider(kavenegar, { apiKey: 'k' }, { fetch: mock(200, { return: { status: 411 } }) });
  const e = await err(new FallbackProvider([badNumber, good]).send(TO, 't', { clientRef: 'm' }));
  assert.equal(e?.errorClass, 'permanent');
});
