// Explicit, additive configuration migration. Never print values or database URLs.
const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');
const { createHash } = require('node:crypto');
const { Pool } = require('pg');
const { databaseOptions } = require('./bootstrap.cjs');
const { createStore, seedValues } = require('./store.cjs');
async function migrate(filename, dryRun = false) {
  const env = filename ? parseEnv(readFileSync(filename, 'utf8')) : process.env;
  const options = databaseOptions(env);
  const url = new URL(options.connectionString);
  const fingerprint = createHash('sha256').update(`${url.hostname}:${url.port}${url.pathname}`).digest('hex').slice(0, 12);
  const pool = new Pool(options);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL lock_timeout=\'10s\'');
    await client.query('SET LOCAL statement_timeout=\'30s\'');
    const before = await client.query("SELECT to_regclass('auth_users') AS users, to_regclass('media') AS media, to_regclass('panel_configuration') AS configuration");
    const counts = async () => ({
      users: before.rows[0].users ? Number((await client.query('SELECT count(*)::text AS n FROM auth_users')).rows[0].n) : 0,
      media: before.rows[0].media ? Number((await client.query('SELECT count(*)::text AS n FROM media')).rows[0].n) : 0,
    });
    const previousCounts = await counts();
    const store = createStore((sql, values) => client.query(sql, values), env);
    const saved = await store.read();
    const expected = seedValues(env);
    // On first import verify each effective value without exposing credentials.
    if (!before.rows[0].configuration && Object.keys(expected).some(key => key !== 'AUTH_SECRET' && expected[key] !== saved.settings[key])) throw new Error('Configuration verification failed');
    if ((env.AUTH_SECRET || env.NEXTAUTH_SECRET) && !before.rows[0].configuration && saved.settings.AUTH_SECRET !== (env.AUTH_SECRET || env.NEXTAUTH_SECRET)) throw new Error('Session secret verification failed');
    const afterCounts = await counts();
    if (JSON.stringify(previousCounts) !== JSON.stringify(afterCounts)) throw new Error('Account or media counts changed');
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    return { target: filename || 'environment', fingerprint, dryRun, imported: !before.rows[0].configuration,
      revision: saved.revision, fields: Object.keys(saved.settings).length, accountAndMediaCountsUnchanged: true };
  } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; }
  finally { client.release(); await pool.end(); }
}
module.exports = { migrate };
if (require.main === module) {
  const args = process.argv.slice(2), at = args.indexOf('--env-file');
  migrate(at >= 0 ? args[at + 1] : undefined, args.includes('--dry-run'))
    .then(result => console.log(JSON.stringify(result)))
    .catch(() => { console.error('Configuration migration failed. No values were printed. Check the database connection and migration permissions.'); process.exitCode = 1; });
}
