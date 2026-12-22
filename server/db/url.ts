// Builds the local development database URL from parts, so no connection string with a
// password is hard-coded. Hosted deploys always pass DATABASE_URL instead.
export function localDbUrl(database: string) {
  const user = process.env.PGUSER ?? 'market';
  const pass = process.env.PGPASSWORD ?? 'market';
  const host = process.env.PGHOST ?? 'localhost';
  const port = process.env.PGPORT ?? '5432';
  return `postgres://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}/${database}`;
}
