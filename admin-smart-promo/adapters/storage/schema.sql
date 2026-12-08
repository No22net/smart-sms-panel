-- admin-smart-promo 1.0.0
-- module: core
CREATE TABLE IF NOT EXISTS promo_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS promo_settings (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS promo_events (id TEXT PRIMARY KEY, at BIGINT NOT NULL, actor TEXT, type TEXT NOT NULL, subject TEXT, data TEXT);
CREATE INDEX IF NOT EXISTS promo_events_type_at ON promo_events (type, at);
-- module: analytics
CREATE TABLE IF NOT EXISTS promo_visit_events (id TEXT PRIMARY KEY, occurred_at BIGINT NOT NULL, session_hash TEXT, path TEXT, referrer_type TEXT, device TEXT, is_bot INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS promo_visit_events_at ON promo_visit_events (occurred_at);
CREATE TABLE IF NOT EXISTS promo_visit_buckets (bucket_start BIGINT PRIMARY KEY, sessions INTEGER NOT NULL DEFAULT 0, pageviews INTEGER NOT NULL DEFAULT 0, bot_pageviews INTEGER NOT NULL DEFAULT 0, orders INTEGER NOT NULL DEFAULT 0, revenue BIGINT NOT NULL DEFAULT 0);
-- module: consent
CREATE TABLE IF NOT EXISTS promo_consent (id TEXT PRIMARY KEY, customer_id TEXT, phone TEXT NOT NULL UNIQUE, status TEXT NOT NULL, source TEXT, text_version TEXT, consented_at BIGINT, opted_out_at BIGINT);
CREATE INDEX IF NOT EXISTS promo_consent_customer ON promo_consent (customer_id);
-- module: coupons
CREATE TABLE IF NOT EXISTS promo_coupons (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, customer_id TEXT NOT NULL, campaign_id TEXT, rules TEXT NOT NULL, valid_from BIGINT, valid_until BIGINT, status TEXT NOT NULL, held_until BIGINT, held_order_id TEXT, redeemed_at BIGINT, redeemed_order_id TEXT, discount_total BIGINT, order_total BIGINT, is_test INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL);
CREATE INDEX IF NOT EXISTS promo_coupons_customer ON promo_coupons (customer_id);
CREATE INDEX IF NOT EXISTS promo_coupons_campaign ON promo_coupons (campaign_id, status);
CREATE TABLE IF NOT EXISTS promo_coupon_attempts (id TEXT PRIMARY KEY, at BIGINT NOT NULL, code_tried TEXT, customer_id TEXT, result TEXT NOT NULL, reason TEXT);
-- module: campaigns
CREATE TABLE IF NOT EXISTS promo_campaigns (id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'campaign', name TEXT, status TEXT NOT NULL, config TEXT NOT NULL, created_by TEXT, created_at BIGINT NOT NULL, confirmed_at BIGINT, paused_reason TEXT, completed_at BIGINT);
-- module: sms
CREATE TABLE IF NOT EXISTS promo_messages (id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, customer_id TEXT NOT NULL, dedupe_key TEXT NOT NULL DEFAULT 'once', phone TEXT NOT NULL, coupon_id TEXT, body TEXT, status TEXT NOT NULL, variant TEXT, error_class TEXT, error_detail TEXT, provider_message_id TEXT, attempts INTEGER NOT NULL DEFAULT 0, segments INTEGER, queued_at BIGINT NOT NULL, next_attempt_at BIGINT, claim_token TEXT, claimed_at BIGINT, sent_at BIGINT, delivered_at BIGINT, UNIQUE (campaign_id, customer_id, dedupe_key));
CREATE INDEX IF NOT EXISTS promo_messages_queue ON promo_messages (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS promo_messages_provider ON promo_messages (provider_message_id);
-- module: automations
CREATE TABLE IF NOT EXISTS promo_automations (id TEXT PRIMARY KEY, name TEXT NOT NULL, trigger_type TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, config TEXT NOT NULL, created_at BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS promo_scheduled (id TEXT PRIMARY KEY, rule_id TEXT NOT NULL, customer_id TEXT NOT NULL, dedupe_key TEXT NOT NULL, run_at BIGINT NOT NULL, status TEXT NOT NULL, payload TEXT, created_at BIGINT NOT NULL, UNIQUE (rule_id, customer_id, dedupe_key));
CREATE INDEX IF NOT EXISTS promo_scheduled_due ON promo_scheduled (status, run_at);
-- module: guard
CREATE TABLE IF NOT EXISTS promo_rate (k TEXT NOT NULL, window_start BIGINT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (k, window_start));
-- module: shortlinks
CREATE TABLE IF NOT EXISTS promo_shortlinks (code TEXT PRIMARY KEY, url TEXT NOT NULL, campaign_id TEXT, clicks INTEGER NOT NULL DEFAULT 0, created_at BIGINT NOT NULL);
