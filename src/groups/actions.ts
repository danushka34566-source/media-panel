'use server';

import { runAuthenticatedAdminServerAction } from '@/auth/server';
import { revalidateAllKeysAndPaths } from '@/media/cache';
import { GroupCatalog } from '.';
import { saveGroupCatalog } from './server';
import { revalidatePath } from 'next/cache';
import { getCustomGroupValues } from './data';
import { getGroupCatalog } from './server';
import { parseGroupAssignments } from '.';
import { query } from '@/platforms/postgres';

export const saveGroupsAction = async (catalog: GroupCatalog) =>
  runAuthenticatedAdminServerAction(async () => {
    try {
      const saved = await saveGroupCatalog(catalog);
      revalidateAllKeysAndPaths(true);
      revalidatePath('/', 'layout');
      return { catalog: saved };
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Could not save groups' };
    }
  }, 'manage-configuration');

export const getCustomGroupChoicesAction = async () =>
  runAuthenticatedAdminServerAction(async () => Object.fromEntries(
    (await getCustomGroupValues(true)).map(set => [set.id, set.items.map(item => item.value)]),
  ));

export const changeCustomGroupValueAction = async (id: string, previous: string, replacement: string | null) =>
  runAuthenticatedAdminServerAction(async () => {
    const catalog = await getGroupCatalog();
    const group = catalog.groups.find(group => group.id === id && group.source === 'custom' && !group.removed);
    if (!group) { throw new Error('Group not found'); }
    const oldValue = parseGroupAssignments({ [id]: [previous] })[id][0];
    const newValue = replacement === null ? null : parseGroupAssignments({ [id]: [replacement] })[id][0];
    await query(`UPDATE media SET custom_groups=jsonb_set(custom_groups, ARRAY[$1],
      COALESCE((SELECT jsonb_agg(DISTINCT CASE WHEN value=$2 THEN $3 ELSE value END)
        FROM jsonb_array_elements_text(custom_groups->$1) AS value
        WHERE value<>$2 OR $3::text IS NOT NULL), '[]'::jsonb)), updated_at=now()
      WHERE custom_groups @> $4::jsonb`, [id, oldValue, newValue, JSON.stringify({ [id]: [oldValue] })]);
    revalidateAllKeysAndPaths();
    revalidatePath('/', 'layout');
  }, 'manage-configuration');
