import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, PoolConfig } from 'pg';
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
    return {
      ...base,
      connectionString: url.replace(/[?&]sslmode=[^&]*/g, ''),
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

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(poolConfig());
    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
