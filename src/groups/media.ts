import 'server-only';
import { GroupAssignments, parseGroupAssignments, GROUP_FOR_MEDIA_FIELD, groupAllowsMedia } from '.';
import { getGroupCatalog } from './server';
import { getMedia } from '@/media/query';
import { convertFormDataToMediaDbInsert } from '@/media/form';
import { mediaReferenceCodesEnabled } from '@/media/reference-code-configuration';
// Validate once before the normal INSERT/UPDATE. Assignments live in the same
// media row, so metadata and groups are committed by the same SQL statement.
export async function convertMediaFormWithGroups(form: FormData) {
  const raw = form.get('customGroups');
  // Disabled fields from an older open editor must neither overwrite nor
  // clear stored codes. Remove the field before its normal validation.
  if (!await mediaReferenceCodesEnabled()) {
    const enabledForm = new FormData();
    for (const [key, value] of form) {
      if (key !== 'referenceCode') enabledForm.append(key, value);
    }
    form = enabledForm;
  }
  const photo = convertFormDataToMediaDbInsert(form);
  if (raw === null) { return photo; }
  const assignments = parseGroupAssignments(raw);
  const catalog = await getGroupCatalog();
  const existing = photo.id ? await getMedia(photo.id, true) : undefined;
  if (existing) {
    // A hidden field must survive an unrelated edit byte-for-byte. Sending it
    // through normal field normalization could otherwise change legacy values.
    for (const [field, id] of Object.entries(GROUP_FOR_MEDIA_FIELD)) {
      const group = catalog.groups.find(group => group.id === id);
      if (Object.hasOwn(photo, field) && (!group || !groupAllowsMedia(group, photo.mediaType)))
        Object.assign(photo, { [field]: existing[field as keyof typeof existing] });
    }
  }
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
