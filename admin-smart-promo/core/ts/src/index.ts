// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
export { createPromo } from './engine/promo';
export type { Promo, PromoOptions, HttpReq, HttpRes } from './engine/promo';
export type { HostAdapter, Customer, AudienceFilter, HostOrder, Settings } from './engine/context';
export { fromPg, fromPrisma, fromSqlite, type SqlExecutor } from './db/executor';
export { migrate, schemaSql, DDL, VERSION } from './db/schema';
export { MODULES, resolve, ALL_IDS } from './modules';
export { createProvider, LogProvider, FallbackProvider } from './providers/index';
export { PRESETS } from './engine/automations';
export * as codes from './codes';
export * as windows from './windows';
export * as offers from './offers';
export { simulate, compareProportions, assign } from './stats';
export { analyse as smsSegments } from './segments';
export { normaliseIranMobile, maskPhone } from './phone';
