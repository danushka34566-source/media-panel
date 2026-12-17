const { randomBytes, createHash } = require('node:crypto');
const catalog = require('./catalog.cjs');
class ConfigurationError extends Error {
  code = 'PANEL_CONFIGURATION_INVALID';
}
const isConfigurationError = error => error?.code === 'PANEL_CONFIGURATION_INVALID';
const STORAGE_BINDINGS = [
  { target: ['NEXT_PUBLIC_DRIVE_ENABLED', 'DRIVE_STORAGE_BASE_URL', 'NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID', 'NEXT_PUBLIC_DRIVE_STORAGE_BUCKET'], private: ['DRIVE_STORAGE_API_KEY'] },
  { target: ['NEXT_PUBLIC_R2_ENABLED', 'NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID', 'NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET', 'NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN'], private: ['CLOUDFLARE_R2_ACCESS_KEY', 'CLOUDFLARE_R2_SECRET_ACCESS_KEY'] },
];
const targetHash = (values, fields) => createHash('sha256').update(JSON.stringify(fields.map(key => [key, values[key] ?? '']))).digest('hex');
function storageBindings(values) {
  try { return JSON.parse(values.__storageBindings || '{}'); } catch { return {}; }
}
function bindStorageCredentials(previous, next) {
  const bindings = storageBindings(previous);
  for (const group of STORAGE_BINDINGS) {
    for (const values of [previous, next]) bindings[targetHash(values, group.target)] =
      Object.fromEntries(group.private.map(key => [key, values[key] ?? '']));
  }
  return { ...next, __storageBindings: JSON.stringify(bindings) };
}
function runtimeValues(settings, built) {
  const values = { ...settings }, bindings = storageBindings(settings);
  for (const group of STORAGE_BINDINGS) {
    const current = targetHash(settings, group.target), active = targetHash(built, group.target);
    if (current !== active) for (const key of group.private) values[key] = bindings[active]?.[key] ?? '';
  }
  return values;
}
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS panel_configuration (
    id boolean PRIMARY KEY DEFAULT true CHECK (id), revision integer NOT NULL DEFAULT 0,
    settings jsonb NOT NULL DEFAULT '{}'::jsonb, completed_at timestamptz,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE panel_configuration ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON panel_configuration FROM PUBLIC;
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON panel_configuration FROM anon; END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON panel_configuration FROM authenticated; END IF;
  END $$;
`;
function seedValues(env) {
  const values = Object.fromEntries(catalog.map(field => [field.key,
    [field.key, ...(field.aliases || [])].map(key => env[key]).find(value => typeof value === 'string' && value.trim())?.trim() ?? field.default]));
  values.AUTH_SECRET = env.AUTH_SECRET || env.NEXTAUTH_SECRET || randomBytes(48).toString('base64url');
  if (!values.NEXT_PUBLIC_DOMAIN) values.NEXT_PUBLIC_DOMAIN = env.AUTH_URL || env.NEXTAUTH_URL || '';
  for (const [toggle, key] of [['PANEL_GOOGLE_ENABLED', 'AUTH_GOOGLE_SECRET'], ['PANEL_EMAIL_ENABLED', 'RESEND_API_KEY'], ['PANEL_SMS_ENABLED', 'TEXTLK_API_TOKEN']]) {
    values[toggle] = env[toggle] ?? (values[key] ? '1' : '0');
  }
  for (const [key, old] of [['NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA', 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_PAGES'],
    ['NEXT_PUBLIC_STATICALLY_OPTIMIZE_MEDIA_OG_IMAGES', 'NEXT_PUBLIC_STATICALLY_OPTIMIZE_OG_IMAGES']]) {
    if (!values[key]) values[key] = env[old] || '';
  }
  if (env.NEXT_PUBLIC_HIDE_SOCIAL === '1' && !env.NEXT_PUBLIC_SOCIAL_NETWORKS) values.NEXT_PUBLIC_SOCIAL_NETWORKS = 'none';
  // Retain the legacy R2 selection when partial Drive public settings existed
  // without a Drive credential. Do not silently switch that installation.
  if (!env.NEXT_PUBLIC_DRIVE_ENABLED && values.DRIVE_STORAGE_BASE_URL &&
    !values.DRIVE_STORAGE_API_KEY && values.CLOUDFLARE_R2_ACCESS_KEY && values.CLOUDFLARE_R2_SECRET_ACCESS_KEY) values.NEXT_PUBLIC_DRIVE_ENABLED = '0';
  return values;
}
function validateUpdates(updates, current) {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates) || Object.keys(updates).length > catalog.length) throw new ConfigurationError('Invalid configuration');
  const values = { ...current };
  for (const [key, raw] of Object.entries(updates)) {
    const field = catalog.find(item => item.key === key && !item.managed);
    if (!field || typeof raw !== 'string' || raw.length > (field.type === 'textarea' ? 16000 : 8192) || /\u0000/.test(raw) || /[\r\n]/.test(raw) && field.type !== 'textarea') throw new ConfigurationError('Invalid configuration field');
    let value = raw.trim();
    // Empty secret fields retain the saved key. Clearing is an explicit action.
    if (field.type === 'secret' && !value) continue;
    if (field.type === 'boolean' && !['0', '1'].includes(value)) throw new ConfigurationError(`${field.label}: choose on or off`);
    if (value && field.type === 'number' && (!/^\d+$/.test(value) || Number(value) < field.min || Number(value) > field.max)) throw new ConfigurationError(`${field.label}: enter ${field.min}–${field.max}`);
    if (field.type === 'select' && !field.choices.includes(value)) throw new ConfigurationError(`${field.label}: choose an available value`);
    if (value && field.type === 'url') {
      let url;
      try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { throw new ConfigurationError(`${field.label}: enter a valid URL`); }
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || (field.origin && url.pathname !== '/')) throw new ConfigurationError(`${field.label}: use an HTTP(S) URL without credentials or query parameters`);
      value = url.href.replace(/\/+$/, '');
    }
    if (value && field.type === 'host') {
      let url;
      try { url = new URL(`https://${value.replace(/^https?:\/\//i, '')}`); } catch { throw new ConfigurationError(`${field.label}: enter a domain`); }
      if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new ConfigurationError(`${field.label}: enter a domain without a path`);
      value = url.host;
    }
    if (value && field.type === 'email' && !/^(?:[^<>\r\n]+<)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(value)) throw new ConfigurationError(`${field.label}: enter a valid sender address`);
    if (value && field.type === 'scripts') {
      for (const part of value.split(',')) {
        let url; try { url = new URL(part.trim()); } catch { throw new ConfigurationError('Enter valid HTTPS script URLs'); }
        if (url.protocol !== 'https:' || url.username || url.password) throw new ConfigurationError('Analytics scripts must use HTTPS');
      }
    }
    if (value && field.type === 'json') { try {
      const parsed = JSON.parse(value);
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' || Object.values(parsed).some(item => typeof item !== 'string')) throw new ConfigurationError();
    } catch { throw new ConfigurationError(`${field.label}: enter a JSON object of media IDs`); } }
    values[key] = value;
  }
  for (const [toggle, keys, name] of [
    ['PANEL_GOOGLE_ENABLED', ['AUTH_GOOGLE_ID', 'AUTH_GOOGLE_SECRET'], 'Google'],
    ['PANEL_EMAIL_ENABLED', ['RESEND_API_KEY', 'RESEND_FROM_EMAIL'], 'Email'],
    ['PANEL_SMS_ENABLED', ['TEXTLK_API_TOKEN', 'TEXTLK_SENDER_ID'], 'SMS'],
  ]) if (values[toggle] === '1' && keys.some(key => !values[key])) throw new ConfigurationError(`Complete the ${name} configuration before enabling it`);
  return values;
}
function createStore(execute, env = process.env) {
  let ready;
  async function ensure() {
    ready ??= (async () => {
      await execute(SCHEMA);
      const defaults = seedValues(env);
      await execute(`INSERT INTO panel_configuration(id,settings) VALUES(true,$1::jsonb)
        ON CONFLICT(id) DO UPDATE SET settings=$1::jsonb || panel_configuration.settings
        WHERE NOT (panel_configuration.settings ?& $2::text[])`, [JSON.stringify(defaults), Object.keys(defaults)]);
    })().catch(error => { ready = undefined; throw error; });
    return ready;
  }
  async function read() {
    await ensure();
    const { rows } = await execute('SELECT revision,settings,completed_at FROM panel_configuration WHERE id=true');
    return rows[0];
  }
  async function save(revision, updates, clearSecrets = [], complete = false) {
    if (!Number.isSafeInteger(revision) || !Array.isArray(clearSecrets) || clearSecrets.length > catalog.length || typeof complete !== 'boolean') throw new ConfigurationError('Invalid configuration');
    const current = await read();
    if (revision !== current.revision) throw new ConfigurationError('Configuration changed in another session. Reload before saving.');
    let values = validateUpdates(updates, current.settings);
    for (const key of clearSecrets) {
      if (!catalog.some(field => field.key === key && field.type === 'secret' && !field.managed)) throw new ConfigurationError('Invalid secret field');
      values[key] = '';
    }
    validateUpdates({}, values);
    if (complete && !values.NEXT_PUBLIC_DOMAIN) throw new ConfigurationError('Complete the panel URL before finishing configuration');
    if (complete && !(
      values.NEXT_PUBLIC_DRIVE_ENABLED !== '0' && values.DRIVE_STORAGE_BASE_URL && values.NEXT_PUBLIC_DRIVE_STORAGE_PROJECT_ID && values.NEXT_PUBLIC_DRIVE_STORAGE_BUCKET && values.DRIVE_STORAGE_API_KEY ||
      values.NEXT_PUBLIC_R2_ENABLED !== '0' && values.NEXT_PUBLIC_CLOUDFLARE_R2_ACCOUNT_ID && values.NEXT_PUBLIC_CLOUDFLARE_R2_BUCKET && values.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_DOMAIN && values.CLOUDFLARE_R2_ACCESS_KEY && values.CLOUDFLARE_R2_SECRET_ACCESS_KEY
    )) throw new ConfigurationError('Complete the storage connection before finishing configuration');
    // Keep old builds on the credentials for their own storage endpoint during
    // a rolling deployment. Never send a new endpoint's key to the old host.
    values = bindStorageCredentials(current.settings, values);
    const { rows } = await execute(`UPDATE panel_configuration SET settings=$1::jsonb,revision=revision+1,
      completed_at=CASE WHEN $3 THEN COALESCE(completed_at,now()) ELSE completed_at END,updated_at=now()
      WHERE id=true AND revision=$2 RETURNING revision,settings,completed_at`, [JSON.stringify(values), revision, complete]);
    if (!rows.length) throw new ConfigurationError('Configuration changed in another session. Reload before saving.');
    return rows[0];
  }
  return { ensure, read, save };
}
const digest = value => createHash('sha256').update(value ?? '').digest('hex');
const buildHashes = values => Object.fromEntries(catalog.filter(field => field.build && (!field.managed || field.trackBuild)).map(field => [field.key, digest(values[field.key])]));
const redact = row => ({ revision: row.revision, completed: Boolean(row.completed_at),
  values: Object.fromEntries(catalog.filter(field => !field.managed).map(field => [field.key, field.type === 'secret' ? '' : row.settings[field.key] ?? field.default])),
  configuredSecrets: catalog.filter(field => field.type === 'secret' && !field.managed && row.settings[field.key]).map(field => field.key),
});
module.exports = { createStore, seedValues, validateUpdates, buildHashes, redact, runtimeValues, isConfigurationError };
