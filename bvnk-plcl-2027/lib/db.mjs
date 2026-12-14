import pg from 'pg';
const { Pool } = pg;
let pool;
export function db() {
  if (!process.env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL trong Environment Variables');
  if (!pool) pool = new Pool({connectionString: process.env.DATABASE_URL, max: 2, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000, statement_timeout: 15000});
  return pool;
}
export async function sql(text, params = []) { return (await db().query(text, params)).rows; }
