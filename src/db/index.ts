/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client, Pool, PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function poolConfig(): PoolConfig {
  const serverless = Boolean(process.env.VERCEL);
  const base: PoolConfig = {
    // Serverless: keep few connections per instance and rely on the provider pooler (PgBouncer/Supavisor).
    max: Number(process.env.DATABASE_POOL_MAX) || (serverless ? 3 : 10),
    idleTimeoutMillis: serverless ? 10_000 : 30_000,
    connectionTimeoutMillis: 15_000,
  };
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) {
    const needsSsl = !/localhost|127\.0\.0\.1/.test(url) && process.env.DATABASE_SSL !== 'false';
    // Discrete fields (not connectionString) so the pooler host can be re-pinned at runtime.
    const u = new URL(url);
    return {
      ...base,
      host: u.hostname,
      port: Number(u.port || 5432),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      database: decodeURIComponent(u.pathname.replace(/^\//, '') || 'postgres'),
      ssl: needsSsl ? { rejectUnauthorized: process.env.DATABASE_SSL_STRICT === 'true' } : undefined,
    };
  }
  return {
    ...base,
    host: process.env.SQL_HOST,
    user: process.env.SQL_USER,
    password: process.env.SQL_PASSWORD,
    database: process.env.SQL_DB_NAME,
  };
}

/**
 * Supabase assigns each project to one of the regional shared-pooler clusters
 * (aws-0-<region> or aws-1-<region>) and only the dashboard shows which. When
 * DATABASE_URL points at a Supabase pooler, we probe the configured host first and
 * fall back to the sibling cluster on "Tenant or user not found", then pin the winner.
 */
function poolerCandidates(host: string | undefined): string[] {
  const m = host?.match(/^aws-(\d)-([a-z0-9-]+)\.pooler\.supabase\.com$/);
  if (!m) return [];
  const [, n, region] = m;
  const others = ['0', '1', '2'].filter((x) => x !== n).map((x) => `aws-${x}-${region}.pooler.supabase.com`);
  return [host as string, ...others];
}

async function pinSupabasePooler(pool: Pool): Promise<void> {
  const opts = (pool as unknown as { options: PoolConfig & { host?: string } }).options;
  const candidates = poolerCandidates(opts.host);
  if (candidates.length < 2) return;
  for (const host of candidates) {
    const client = new Client({ ...opts, host });
    try {
      await client.connect();
      await client.end();
      opts.host = host;
      if (host !== candidates[0]) console.log(JSON.stringify({ level: 'info', msg: 'supabase_pooler_pinned', host }));
      return;
    } catch (err) {
      await client.end().catch(() => undefined);
      if (!/tenant or user not found/i.test(String((err as Error).message))) return; // other errors: keep host, surface normally
    }
  }
}

export const createPool = () => {
  if (!global._postgresPool) {
    const pool = new Pool(poolConfig());
    const ready = pinSupabasePooler(pool);
    const origConnect = pool.connect.bind(pool) as (...a: unknown[]) => unknown;
    (pool as unknown as { connect: (...a: unknown[]) => unknown }).connect = (...args: unknown[]) => {
      if (typeof args[0] === 'function') {
        ready.then(() => origConnect(...args), () => origConnect(...args));
        return undefined;
      }
      return ready.then(() => origConnect(), () => origConnect());
    };
    global._postgresPool = pool;
    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
