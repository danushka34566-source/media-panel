import 'server-only';

import { query } from '@/platforms/postgres';
import { BUILTIN_GROUPS, GroupCatalog,
  validateGroupCatalog } from '.';

const GROUP_CONFIGURATION_SCHEMA = `
  CREATE TABLE IF NOT EXISTS media_group_configuration (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    revision INTEGER NOT NULL DEFAULT 0,
    groups JSONB NOT NULL DEFAULT '[]'::jsonb
  );
  ALTER TABLE media_group_configuration ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON media_group_configuration FROM PUBLIC;
  DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
      REVOKE ALL ON media_group_configuration FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
      REVOKE ALL ON media_group_configuration FROM authenticated;
    END IF;
  END $$;
  INSERT INTO media_group_configuration (id) VALUES (TRUE) ON CONFLICT DO NOTHING;
`;
let ready: Promise<unknown> | undefined;
export const ensureGroupConfiguration = () => ready ??= query(GROUP_CONFIGURATION_SCHEMA)
  .catch(error => {
    // A second process may create the same PostgreSQL catalog entry first.
    if (['42P07', '23505'].includes(error?.code)) { return query(GROUP_CONFIGURATION_SCHEMA); }
    throw error;
  }).catch(error => { ready = undefined; throw error; });

export const defaultGroupCatalog = (): GroupCatalog => {
  const legacy = process.env.NEXT_PUBLIC_CATEGORY_VISIBILITY?.trim() || undefined;
  const keys = legacy?.split(',').map(key => key.trim());
  const groups = BUILTIN_GROUPS.map(group => ({ ...group,
    enabled: keys && !['categories', 'studios', 'performers', 'content-types', 'favourites']
      .includes(group.id) ? keys.includes(group.id) : group.enabled,
  }));
  if (keys) { groups.sort((a, b) => {
    const ai = keys.indexOf(a.id), bi = keys.indexOf(b.id);
    return (ai < 0 ? 100 : ai) - (bi < 0 ? 100 : bi);
  }); }
  return { revision: 0, groups };
};

export async function getGroupCatalog(): Promise<GroupCatalog> {
  await ensureGroupConfiguration();
  const { rows } = await query('SELECT revision, groups FROM media_group_configuration WHERE id=TRUE');
  const row = rows[0];
  if (!row.groups.length) return { ...defaultGroupCatalog(), revision: row.revision };
  // Older releases allowed built-in removal. Retain its hidden state while
  // restoring a permanent definition, so existing media and labels survive.
  const stored = row.groups.map((group: GroupCatalog['groups'][number]) =>
    BUILTIN_GROUPS.some(builtin => builtin.id === group.id) && group.removed
      ? { ...group, removed: false, enabled: false } : group);
  return { revision: row.revision,
    groups: validateGroupCatalog(stored, { revision: row.revision, groups: stored }) };
}

export const getGroupCatalogSafe = () => getGroupCatalog().catch(() => defaultGroupCatalog());

export async function saveGroupCatalog(input: GroupCatalog) {
  const current = await getGroupCatalog();
  if (!Number.isSafeInteger(input.revision) || input.revision !== current.revision) {
    throw new Error('Groups changed in another session. Reload before saving.');
  }
  const groups = validateGroupCatalog(input.groups, current);
  const result = await query(`UPDATE media_group_configuration
    SET groups=$1::jsonb, revision=revision+1 WHERE id=TRUE AND revision=$2
    RETURNING revision`, [JSON.stringify(groups), input.revision]);
  if (!result.rowCount) { throw new Error('Groups changed in another session. Reload before saving.'); }
  return { revision: result.rows[0].revision as number, groups };
}
