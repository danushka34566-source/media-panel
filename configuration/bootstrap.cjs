const { Pool } = require('pg');
const { readFile, writeFile, mkdir } = require('node:fs/promises');
const path = require('node:path');
const catalog = require('./catalog.cjs');
const { createStore, buildHashes } = require('./store.cjs');

function databaseOptions(env = process.env) {
  const value = env.DATABASE_URL?.trim() || env.POSTGRES_URL?.trim();
  if (!value) throw new Error('Set DATABASE_URL to the PostgreSQL connection URL before starting the panel.');
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('DATABASE_URL must be a PostgreSQL URL');
  const mode = url.searchParams.get('sslmode');
  const supabase = /(?:^|\.)supabase\.co$|\.pooler\.supabase\.com$/i.test(url.hostname);
  const disabled = mode === 'disable' || (!mode && (env.DISABLE_POSTGRES_SSL === '1' || supabase && env.DISABLE_POSTGRES_SSL !== '0'));
  // Retain the old provider defaults for legacy installations. Explicit
  // sslmode=verify-full always enables certificate validation.
  const relaxedLegacy = !mode && supabase && !disabled;
  url.searchParams.delete('sslmode');
  return { connectionString: url.href, ssl: disabled ? false : { rejectUnauthorized: !relaxedLegacy },
    max: 2, connectionTimeoutMillis: 10000, idleTimeoutMillis: 1000 };
}
async function bootstrap(phase) {
  if (process.env.NODE_ENV === 'test') return null;
  const pool = new Pool(databaseOptions());
  let row;
  try {
    const store = createStore((sql, values) => pool.query(sql, values));
    row = await store.read();
    if ((await pool.query("SELECT to_regclass('application_configuration') AS name")).rows[0].name) {
      const { rows } = await pool.query('SELECT key,value FROM application_configuration');
      const application = Object.fromEntries(rows.map(item => [item.key, item.value]));
      for (const field of catalog.filter(item => item.applicationKey)) if (application[field.applicationKey] !== undefined)
        row.settings[field.key] = ['true', '1', 'on'].includes(application[field.applicationKey]) ? '1' : '0';
    }
    for (const field of catalog.filter(item => item.applicationKey)) row.settings[field.key] =
      ['true', '1', 'on'].includes(row.settings[field.key]) ? '1' : '0';
  } catch {
    // Driver errors may contain connection details. Keep them out of build logs.
    throw new Error('Could not load panel configuration from PostgreSQL. Check DATABASE_URL and database permissions/connectivity.');
  } finally { await pool.end(); }
  const building = phase === 'phase-production-build';
  const developing = phase === 'phase-development-server';
  let snapshot;
  if (!building && !developing) {
    try { snapshot = JSON.parse(await readFile(path.join(process.cwd(), '.next/panel-configuration.json'), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') throw new Error('Invalid panel build configuration'); }
  }
  const builtValues = snapshot?.values;
  for (const field of catalog) {
    const value = field.build && field.type !== 'secret' && builtValues ? builtValues[field.key] : row.settings[field.key];
    const effective = typeof value === 'string' ? value : field.default;
    if (effective === '') delete process.env[field.key];
    else process.env[field.key] = effective;
  }
  process.env.POSTGRES_URL = process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL;
  process.env.AUTH_SECRET = row.settings.AUTH_SECRET;
  // Avoid an obsolete alias overriding the configured canonical site origin.
  if (process.env.NEXT_PUBLIC_DOMAIN) process.env.AUTH_URL = process.env.NEXT_PUBLIC_DOMAIN;
  else delete process.env.AUTH_URL;
  delete process.env.NEXTAUTH_URL;
  // Remove historical public aliases after their one-time import.
  for (const field of catalog) for (const alias of field.aliases || []) delete process.env[alias];
  for (const alias of ['NEXT_PUBLIC_HIDE_SOCIAL', 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_PAGES', 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_OG_IMAGES']) delete process.env[alias];
  return { values: Object.fromEntries(catalog.filter(field => field.build && field.type !== 'secret').map(field => [field.key, row.settings[field.key] ?? field.default])),
    hashes: buildHashes(row.settings) };
}
async function writeBuildSnapshot(distDir, snapshot) {
  if (!snapshot) return;
  await mkdir(distDir, { recursive: true });
  // Contains public/server display settings and hashes, never private keys.
  await writeFile(path.join(distDir, 'panel-configuration.json'), JSON.stringify(snapshot), { mode: 0o600 });
}
module.exports = { bootstrap, databaseOptions, writeBuildSnapshot };
