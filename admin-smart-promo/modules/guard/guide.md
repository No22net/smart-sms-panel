# guard - abuse protection

Store-backed fixed-window rate limits on coupon apply: per session (`sessionKey`) and per account, `applyPerMinute` (10) and `applyPerDay` (50). Over the limit -> `{ ok: false, reason: 'rate_limited', detail.retryAfterSeconds }`. Pass `sessionKey` from your session/cookie id. If you also expose OTP login, bind guest checkout to a verified phone yourself; the engine only sees the customer id you pass.
