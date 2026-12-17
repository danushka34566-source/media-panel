/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { BUILTIN_GROUPS, GroupCatalog, MediaGroup, parseGroupAssignments } from '.';
import { ensureGroupConfiguration, getGroupCatalog, saveGroupCatalog, defaultGroupCatalog } from './server';
import { getCustomGroupValues } from './data';
import { changeCustomGroupValueAction, saveGroupsAction } from './actions';
import { getWheresFromOptions } from '@/db';
import { migrationForError } from '@/db/migration';

let mockDb: PGlite;
let mockAllowed = true;
const mockQuery = async (statement: string, values?: unknown[]) => {
  const result = !values && statement.includes(';')
    ? (await mockDb.exec(statement)).at(-1)! : await mockDb.query(statement, values);
  return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
};
jest.mock('@/platforms/postgres', () => ({ query: (...args: [string, unknown[]?]) => mockQuery(...args) }));
jest.mock('@/db/query', () => ({ safelyQuery: (fn: () => unknown) => fn() }));
jest.mock('@/media/query', () => ({ getUniqueCategories: async () => [], getUniqueStudiosWithMeta: async () => [],
  getUniquePerformersWithMeta: async () => [], getUniqueVideoContentTypesWithMeta: async () => [] }));
jest.mock('@/media/cache', () => ({ revalidateAllKeysAndPaths: jest.fn() }));
jest.mock('@/app/path', () => ({}));
jest.mock('@/app/config', () => ({ USER_DEFAULT_SORT_BY: 'createdAt' }));
jest.mock('@/auth/server', () => ({ runAuthenticatedAdminServerAction: (fn: () => unknown, capability: string) => {
  if (!mockAllowed || capability !== 'manage-configuration') { return Promise.reject(new Error('Unauthorized')); }
  return fn();
} }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn() }));

const custom: MediaGroup = { id: 'custom-project', slug: 'projects', label: 'Projects', source: 'custom',
  enabled: true, removed: false, scope: 'both' };
const addCustom = async (override: Partial<MediaGroup> = {}) => {
  const catalog = await getGroupCatalog();
  return saveGroupCatalog({ ...catalog, groups: [...catalog.groups, { ...custom, ...override }] });
};
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await ensureGroupConfiguration();
  await mockDb.exec(`CREATE TABLE media(id text PRIMARY KEY, url text, media_type text, hidden boolean DEFAULT false,
    custom_groups jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz DEFAULT now());`);
});
beforeEach(async () => {
  mockAllowed = true;
  await mockDb.exec('UPDATE media_group_configuration SET groups=\'[]\',revision=0; DELETE FROM media;');
});
afterAll(async () => { await mockDb.close(); });

it('lists every supported built-in and secures the configuration table', async () => {
  expect((await getGroupCatalog()).groups.map(group => group.id)).toEqual(BUILTIN_GROUPS.map(group => group.id));
  expect(BUILTIN_GROUPS.some(group => /recipe/i.test(group.id))).toBe(false);
  const result = await mockDb.query('SELECT relrowsecurity FROM pg_class WHERE relname=\'media_group_configuration\'');
  expect(result.rows[0]).toEqual({ relrowsecurity: true });
});

it('retains built-in defaults when no legacy visibility list is configured', () => {
  const env = jest.replaceProperty(process, 'env', { ...process.env, NEXT_PUBLIC_CATEGORY_VISIBILITY: '' });
  try { expect(defaultGroupCatalog().groups).toEqual(BUILTIN_GROUPS); } finally { env.restore(); }
});

it('reorders built-ins and controls availability without changing names or removing them', async () => {
  let catalog = await getGroupCatalog();
  catalog.groups.reverse();
  catalog.groups = catalog.groups.map(group => group.id === 'tags' ? { ...group, scope: 'photo', enabled: false } : group);
  catalog = await saveGroupCatalog(catalog);
  expect(catalog.groups[0].id).toBe('favourites');
  expect(catalog.groups.find(group => group.id === 'tags')).toMatchObject({ label: 'Tags', scope: 'photo', enabled: false, removed: false });
  const restored = await saveGroupCatalog({ ...catalog, groups: catalog.groups.map(group => group.id === 'tags'
    ? { ...group, enabled: true, scope: 'video' } : group) });
  expect(restored.groups.find(group => group.id === 'tags')?.enabled).toBe(true);
  expect((await getGroupCatalog()).groups.find(group => group.id === 'tags')?.scope).toBe('video');
});

it('rejects ambiguous names, duplicate addresses and changes to built-in sources', async () => {
  const catalog = await getGroupCatalog();
  for (const change of [{ ...custom, label: 'Tags' }, { ...custom, slug: 'tags' },
    { ...custom, source: 'builtin' }, { ...custom, id: '__proto__' }]) {
    await expect(saveGroupCatalog({ ...catalog, groups: [...catalog.groups, change] } as GroupCatalog)).rejects.toThrow();
  }
  await expect(saveGroupCatalog({ ...catalog, groups: catalog.groups.map(group => group.id === 'tags'
    ? { ...group, scope: 'invalid' } : group) } as GroupCatalog)).rejects.toThrow();
  expect((await getGroupCatalog()).revision).toBe(0);
});

it('rejects built-in renaming, removal, omission and identity changes', async () => {
  const catalog = await getGroupCatalog();
  for (const patch of [{ label: 'Topics' }, { removed: true }, { slug: 'topics' }, { source: 'custom' }]) {
    await expect(saveGroupCatalog({ ...catalog, groups: catalog.groups.map(group => group.id === 'tags'
      ? { ...group, ...patch } : group) } as GroupCatalog)).rejects.toThrow();
  }
  await expect(saveGroupCatalog({ ...catalog, groups: catalog.groups.filter(group => group.id !== 'tags') })).rejects.toThrow();
});

it('retains legacy renamed/removed built-ins without exposing or deleting their metadata', async () => {
  const groups = BUILTIN_GROUPS.map(group => group.id === 'tags'
    ? { ...group, label: 'Topics', removed: true } : group);
  await mockQuery('UPDATE media_group_configuration SET groups=$1::jsonb', [JSON.stringify(groups)]);
  const catalog = await getGroupCatalog();
  expect(catalog.groups.find(group => group.id === 'tags')).toMatchObject({ label: 'Topics', removed: false, enabled: false });
  await saveGroupCatalog(catalog);
  expect((await getGroupCatalog()).groups.find(group => group.id === 'tags')?.label).toBe('Topics');
});

it('detects simultaneous configuration edits instead of losing an update', async () => {
  const catalog = await getGroupCatalog();
  const results = await Promise.allSettled([saveGroupCatalog(catalog), saveGroupCatalog(catalog)]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
  expect((await getGroupCatalog()).revision).toBe(1);
});

it('counts custom values with hidden media, duplicate URLs and media scope handled correctly', async () => {
  await addCustom({ scope: 'photo' });
  for (const [id, url, type, hidden] of [['one', 'a', 'photo', false], ['copy', 'a', 'photo', false],
    ['two', 'b', 'photo', false], ['private', 'c', 'photo', true], ['video', 'd', 'video', false]]) {
    await mockQuery('INSERT INTO media(id,url,media_type,hidden,custom_groups) VALUES($1,$2,$3,$4,$5)',
      [id, url, type, hidden, JSON.stringify({ [custom.id]: ['Travel'] })]);
  }
  expect((await getCustomGroupValues())[0].items).toEqual([{ value: 'Travel', count: 2, path: '/group/projects/Travel' }]);
  expect((await getCustomGroupValues(true))[0].items[0].count).toBe(4);
  const { wheres, wheresValues } = getWheresFromOptions({ group: { id: custom.id, value: 'Travel', scope: 'photo' } });
  const result = await mockQuery(`SELECT id FROM media ${wheres}`, wheresValues);
  expect(result.rows.map(row => (row as { id: string }).id).sort()).toEqual(['copy', 'one', 'two']);
});

it('renames and removes assignments atomically without deleting media or other groups', async () => {
  await addCustom();
  await mockQuery('INSERT INTO media(id,url,media_type,custom_groups) VALUES(\'one\',\'a\',\'photo\',$1)',
    [JSON.stringify({ [custom.id]: ['A', 'B'], 'custom-other': ['Keep'] })]);
  await changeCustomGroupValueAction(custom.id, 'A', 'B');
  let result = await mockQuery('SELECT custom_groups FROM media');
  expect(result.rows[0]).toEqual({ custom_groups: { [custom.id]: ['B'], 'custom-other': ['Keep'] } });
  await changeCustomGroupValueAction(custom.id, 'B', null);
  result = await mockQuery('SELECT custom_groups FROM media');
  expect(result.rows[0]).toEqual({ custom_groups: { [custom.id]: [], 'custom-other': ['Keep'] } });
});

it('keeps assignments when a group is removed and shows them after restoring it', async () => {
  let catalog = await addCustom();
  await mockQuery('INSERT INTO media(id,url,media_type,custom_groups) VALUES(\'one\',\'a\',\'video\',$1)', [JSON.stringify({ [custom.id]: ['A'] })]);
  catalog = await saveGroupCatalog({ ...catalog, groups: catalog.groups.map(group => group.id === custom.id
    ? { ...group, removed: true } : group) });
  expect(await getCustomGroupValues()).toEqual([]);
  await saveGroupCatalog({ ...catalog, groups: catalog.groups.map(group => group.id === custom.id
    ? { ...group, label: 'Collections', removed: false, enabled: true } : group) });
  expect((await getCustomGroupValues())[0].items[0]).toMatchObject({ value: 'A', path: '/group/projects/A' });
});

it('enforces configuration permissions on both definitions and value changes', async () => {
  mockAllowed = false;
  await expect(saveGroupsAction(await getGroupCatalog())).rejects.toThrow('Unauthorized');
  await expect(changeCustomGroupValueAction(custom.id, 'A', null)).rejects.toThrow('Unauthorized');
});

it('upgrades an existing media table when a qualified projection first requests groups', async () => {
  await mockDb.exec("INSERT INTO media(id,url,media_type) VALUES('legacy','keep-original','photo'); ALTER TABLE media DROP COLUMN custom_groups;");
  let failure: unknown;
  try { await mockQuery('SELECT p.custom_groups FROM media p'); } catch (error) { failure = error; }
  const migration = migrationForError(failure);
  expect(migration?.label).toBe('16: Custom Media Groups');
  await migration?.run();
  expect((await mockQuery('SELECT id,url,custom_groups FROM media')).rows).toEqual([
    { id: 'legacy', url: 'keep-original', custom_groups: {} },
  ]);
  const indexes = await mockQuery("SELECT indexdef FROM pg_indexes WHERE tablename='media' AND indexname='media_custom_groups_idx'");
  expect(indexes.rows[0]).toEqual(expect.objectContaining({ indexdef: expect.stringContaining('USING gin') }));
});

it.each(['{"__proto__":["x"]}', '{"custom-x":["../escape"]}', '{"custom-x":[".."]}',
  '{"custom-x":["a,b"]}', '{"custom-x":[3]}'])('rejects malformed assignments: %s', value => {
  expect(() => parseGroupAssignments(value)).toThrow();
});
