import { mkdirSync } from 'node:fs';
import pg from 'pg';
import { config } from './config.js';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id SERIAL PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
     password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
     created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS balls (
     match_id TEXT NOT NULL, seq INTEGER NOT NULL, game INTEGER NOT NULL,
     innings INTEGER NOT NULL, over_no INTEGER NOT NULL, data TEXT NOT NULL,
     commentary TEXT NOT NULL, commentary_source TEXT NOT NULL DEFAULT 'template',
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (match_id, seq))`,
  `CREATE INDEX IF NOT EXISTS balls_game ON balls (match_id, game, innings, over_no)`,
  `CREATE TABLE IF NOT EXISTS predictions (
     id SERIAL PRIMARY KEY, match_id TEXT NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL,
     over_no INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), bucket TEXT NOT NULL,
     points INTEGER, actual_runs INTEGER, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     UNIQUE (match_id, game, innings, over_no, user_id))`,
  `CREATE TABLE IF NOT EXISTS chat (
     id SERIAL PRIMARY KEY, match_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
     name TEXT NOT NULL, text TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS summaries (
     match_id TEXT NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL, data TEXT NOT NULL,
     PRIMARY KEY (match_id, game, innings))`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (endpoint TEXT PRIMARY KEY, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

/** Real Postgres when DATABASE_URL is set; otherwise PGlite (embedded Postgres, same SQL). */
export async function openDb(): Promise<Db> {
  let db: Db;
  if (config.databaseUrl) {
    const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
    pool.on('error', (e) => console.error('[db]', e.message));
    db = {
      query: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const inMemory = config.dataDir === 'memory';
    if (!inMemory) mkdirSync(config.dataDir, { recursive: true });
    const lite = new PGlite(inMemory ? undefined : config.dataDir);
    await lite.waitReady;
    db = {
      query: async (sql, params) => (await lite.query(sql, params as any[])).rows as any[],
      close: () => lite.close(),
    };
  }
  // Two instances may boot together; a duplicate-object race is harmless on retry.
  for (const statement of SCHEMA) {
    await db.query(statement).catch(() => db.query(statement));
  }
  return db;
}
