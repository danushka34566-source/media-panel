import 'server-only';
import { GroupAssignments, parseGroupAssignments } from '.';
import { getGroupCatalog } from './server';
import { getMedia } from '@/media/query';
import { convertFormDataToMediaDbInsert } from '@/media/form';
// Validate once before the normal INSERT/UPDATE. Assignments live in the same
// media row, so metadata and groups are committed by the same SQL statement.
export async function convertMediaFormWithGroups(form: FormData) {
  const raw = form.get('customGroups');
  const photo = convertFormDataToMediaDbInsert(form);
  if (raw === null) { return photo; }
  const assignments = parseGroupAssignments(raw);
  const catalog = await getGroupCatalog();
  const existing = photo.id ? await getMedia(photo.id, true) : undefined;
  for (const [id, values] of Object.entries(assignments)) {
    const group = catalog.groups.find(group => group.id === id && group.source === 'custom');
    if (!group || group.removed || !group.enabled ||
      (group.scope !== 'both' && group.scope !== photo.mediaType)) {
      if (JSON.stringify(existing?.customGroups?.[id] ?? []) !== JSON.stringify(values)) {
        throw new Error('A group is unavailable for this media. Reload the editor.');
      }
    }
  }
  const preserved: GroupAssignments = { ...existing?.customGroups, ...assignments };
  photo.customGroups = preserved;
  return photo;
}
