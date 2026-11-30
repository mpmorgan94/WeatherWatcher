// A D1-compatible database backed by Node's built-in SQLite, loaded with the real schema.sql.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

const norm = (params: unknown[]) => params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v)) as any[];
const plain = (r: any) => (r ? { ...r } : null);

export function makeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../../schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql: string, params: unknown[] = []): any => ({
    bind: (...p: unknown[]) => stmt(sql, p),
    first: async () => plain(db.prepare(sql).get(...norm(params))),
    all: async () => ({ results: db.prepare(sql).all(...norm(params)).map(plain), success: true }),
    run: async () => ({ success: true, meta: { changes: Number(db.prepare(sql).run(...norm(params)).changes) } }),
    exec: () => db.prepare(sql).run(...norm(params)),
  });
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: any[]) => list.map((s) => s.exec()),
    raw: db,
    rows: (sql: string, ...p: unknown[]) => db.prepare(sql).all(...norm(p)).map(plain) as any[],
  };
}
