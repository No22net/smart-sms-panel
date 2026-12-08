import { readFileSync } from 'node:fs';
export function vec<T = any>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../../../vectors/${name}.json`, import.meta.url), 'utf8')) as T;
}
