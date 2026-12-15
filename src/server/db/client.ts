import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

const IS_SERVERLESS =
  process.env.VERCEL === '1' || process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined;

/** Tamanho do pool: pequeno em serverless (Neon/Vercel), default local maior. */
function defaultPoolMax(): number {
  if (IS_SERVERLESS) {
    const envMax = Number.parseInt(process.env.PG_POOL_MAX || '', 10);
    return Number.isFinite(envMax) && envMax > 0 ? envMax : 1;
  }
  return 15;
}

let pool: Pool | null = null;
let dbInstance: NodePgDatabase<typeof schema> | null = null;

export function getPgPool(): Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        'DATABASE_URL não configurada para o driver PostgreSQL. Defina DATABASE_URL no ambiente (ex.: postgres://aprovafoco:aprovafoco@localhost:5432/aprovafoco).',
      );
    }
    // Neon exige SSL (sslmode=require na URL). Respeita sslmode informado na
    // DATABASE_URL; não força outro valor. Em serverless o pool fica pequeno
    // (max 1-2) e fecha conexões ociosas rapidamente para não exaurir conexões
    // do Neon entre invocações serverless.
    pool = new Pool({
      connectionString,
      max: defaultPoolMax(),
      idleTimeoutMillis: IS_SERVERLESS ? 10_000 : 30_000,
      // Em serverless permite que o processo encerre mesmo com pool ocioso;
      // local mantém o comportamento anterior (sem allowExitOnIdle).
      allowExitOnIdle: IS_SERVERLESS,
    });
  }
  return pool;
}

export function getPgDb(): NodePgDatabase<typeof schema> {
  if (!dbInstance) {
    dbInstance = drizzle(getPgPool(), { schema });
  }
  return dbInstance;
}

export function isServerless(): boolean {
  return IS_SERVERLESS;
}
