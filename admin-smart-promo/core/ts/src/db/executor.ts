// admin-smart-promo v1.0.0 - (c) 2026 No22net - Admin Smart Promo Use License v1.0 - origin-id: asp-7f3k9q2x
// The ONLY thing the host project provides for storage: a tiny SQL executor. SQL uses `?` placeholders.
// Supported databases: PostgreSQL and SQLite (MySQL is not supported in 1.0.0: the SQL uses ON CONFLICT).
export type Row = Record<string, unknown>;

export interface SqlExecutor {
  /** run a write; returns the number of affected rows */
  run(sql: string, params?: unknown[]): Promise<number>;
  all<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  /** optional: run `fn` atomically. Without it, batches are written sequentially (still idempotent by unique keys). */
  transaction?<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}

/** `?` -> `$1, $2 ...` (skips `?` inside single-quoted strings) */
export function toPgPlaceholders(sql: string): string {
  let n = 0;
  let inStr = false;
  let out = '';
  for (const ch of sql) {
    if (ch === "'") inStr = !inStr;
    out += ch === '?' && !inStr ? `$${++n}` : ch;
  }
  return out;
}

export const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
export const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

type PgQueryable = { query(sql: string, params?: unknown[]): Promise<{ rows: any[]; rowCount: number | null }> };
type PgPool = PgQueryable & { connect?(): Promise<PgQueryable & { release(): void }> };

/**
 * node-postgres Pool (recommended, enables real transactions) or Client.
 * Call `pg.types.setTypeParser(20, Number)` once so BIGINT comes back as a number (the store also converts defensively).
 */
export function fromPg(pool: PgPool): SqlExecutor {
  const make = (q: PgQueryable): SqlExecutor => ({
    run: async (sql, p = []) => (await q.query(toPgPlaceholders(sql), p)).rowCount ?? 0,
    all: async (sql, p = []) => (await q.query(toPgPlaceholders(sql), p)).rows,
  });
  const ex = make(pool);
  const connect = pool.connect?.bind(pool);
  if (connect) {
    ex.transaction = async (fn) => {
      const client = await connect();
      try {
        await client.query('BEGIN');
        const tx = make(client);
        tx.transaction = (f) => f(tx); // nested = same transaction
        const r = await fn(tx);
        await client.query('COMMIT');
        return r;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    };
  }
  return ex;
}

/** Prisma client: `fromPrisma(prisma, 'postgres' | 'sqlite')`. */
export function fromPrisma(
  prisma: { $executeRawUnsafe(sql: string, ...v: unknown[]): Promise<number>; $queryRawUnsafe<T = unknown>(sql: string, ...v: unknown[]): Promise<T> },
  dialect: 'postgres' | 'sqlite',
): SqlExecutor {
  const s = (sql: string) => (dialect === 'postgres' ? toPgPlaceholders(sql) : sql);
  return {
    run: (sql, p = []) => prisma.$executeRawUnsafe(s(sql), ...p),
    all: <T>(sql: string, p: unknown[] = []) => prisma.$queryRawUnsafe<T[]>(s(sql), ...p),
  };
}

/** node:sqlite (Node 22+) or any better-sqlite3-like object. Used by the tests and handy for local demos. */
export function fromSqlite(db: { prepare(sql: string): { run(...a: any[]): { changes: number | bigint }; all(...a: any[]): any[] }; exec(sql: string): void }): SqlExecutor {
  let depth = 0;
  const ex: SqlExecutor = {
    run: async (sql, p = []) => Number(db.prepare(sql).run(...p).changes),
    all: async (sql, p = []) => db.prepare(sql).all(...p).map((r) => ({ ...r })),
    transaction: async (fn) => {
      if (depth > 0) return fn(ex);
      depth++;
      db.exec('BEGIN IMMEDIATE');
      try {
        const r = await fn(ex);
        db.exec('COMMIT');
        return r;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
    },
  };
  return ex;
}
