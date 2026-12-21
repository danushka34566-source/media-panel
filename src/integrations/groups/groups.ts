import { z } from 'zod';
import type { PoolClient } from 'pg';
import { getGroupCatalog, ensureGroupConfiguration } from '@/groups/server';
import {
  groupAllowsMedia, parseGroupAssignments, GROUP_VALUES_ERROR,
  type GroupAssignments, type GroupCatalog,
} from '@/groups';
import { UploadError } from '@/access/uploads/jobs';

export const customGroupPatch = z.record(z.string(), z.array(z.string()))
  .transform((value, context) => {
    try {
      if (JSON.stringify(value).length > 32_000) throw new Error();
      const assignments = parseGroupAssignments(value);
      return Object.fromEntries(Object.entries(assignments)
        .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
        .map(([id, values]) => [id, values.sort()]));
    } catch {
      context.addIssue({ code: 'custom', message: GROUP_VALUES_ERROR });
      return z.NEVER;
    }
  });

export async function integrationGroups() {
  const catalog = await getGroupCatalog();
  return {
    revision: catalog.revision,
    groups: catalog.groups.filter(group =>
      group.source === 'custom' && groupAllowsMedia(group, 'video')),
  };
}

// Initialization uses the ordinary pool before the upload transaction starts.
export const ensureIntegrationGroups = ensureGroupConfiguration;

export async function lockIntegrationGroups(
  client: Pick<PoolClient, 'query'>,
  revision: number,
  assignments: GroupAssignments,
) {
  const { rows: [catalog] } = await client.query<GroupCatalog>(
    'SELECT revision,groups FROM media_group_configuration WHERE id=TRUE FOR SHARE',
  );
  if (!catalog || catalog.revision !== revision) {
    throw new UploadError(409, 'group_catalog_changed',
      'Group configuration changed. Read the current groups before syncing.');
  }
  for (const id of Object.keys(assignments)) {
    const group = catalog.groups.find(group => group.id === id);
    if (!group || group.source !== 'custom' ||
        !groupAllowsMedia(group, 'video')) {
      throw new UploadError(409, 'group_unavailable',
        'A requested custom group is unavailable for video media.');
    }
  }
}

type Conflict = { current: unknown; incoming: unknown; previous: unknown };
const canonical = (values: string[] | undefined) =>
  [...new Set(values ?? [])].sort();
const equal = (a: string[] | undefined, b: string[] | undefined) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export function mergeCustomGroups(
  current: GroupAssignments | null,
  previous: GroupAssignments | undefined,
  incoming: GroupAssignments,
) {
  const value = { ...current }, baseline = { ...previous };
  const applied: string[] = [], conflicts: Record<string, Conflict> = {};
  for (const [id, values] of Object.entries(incoming)) {
    const existing = value[id], old = baseline[id];
    const field = `customGroups.${id}`;
    if (equal(existing, values) || equal(existing, old)) {
      value[id] = values;
      baseline[id] = values;
      applied.push(field);
    } else {
      conflicts[field] = {
        current: canonical(existing), incoming: values,
        previous: canonical(old),
      };
    }
  }
  return { value, baseline, applied, conflicts };
}
