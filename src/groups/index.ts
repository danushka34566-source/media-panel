export type MediaGroup = {
  id: string
  slug: string
  label: string
  source: 'builtin' | 'custom'
  scope: 'both' | 'photo' | 'video'
  enabled: boolean
  removed: boolean
};

export type GroupCatalog = { revision: number, groups: MediaGroup[] };
export type GroupAssignments = Record<string, string[]>;
export const GROUP_VALUES_ERROR = 'Use up to 50 values per group, each 1–100 characters. Avoid slashes and line breaks.';

export const BUILTIN_GROUPS: MediaGroup[] = [
  ['recents', 'Recents'], ['years', 'Years'], ['cameras', 'Cameras'],
  ['lenses', 'Lenses'], ['albums', 'Albums'], ['tags', 'Tags'],
  ['films', 'Films'], ['focal-lengths', 'Focal lengths'],
  ['categories', 'Categories'], ['studios', 'Studios'],
  ['performers', 'Performers'], ['content-types', 'Content types'],
  ['favourites', 'Favorites'],
].map(([id, label]) => ({
  id, slug: id, label, source: 'builtin', scope:
    ['studios', 'performers', 'content-types'].includes(id) ? 'video' : 'both',
  enabled: !['years', 'focal-lengths'].includes(id), removed: false,
}));

export const visibleGroups = (catalog: GroupCatalog) =>
  catalog.groups.filter(group => group.enabled && !group.removed);

export const GROUP_FOR_MEDIA_FIELD: Readonly<Record<string, string>> = {
  tags: 'tags', categories: 'categories', studio: 'studios', performers: 'performers',
  contentType: 'content-types', albums: 'albums', film: 'films', make: 'cameras', model: 'cameras',
  lensMake: 'lenses', lensModel: 'lenses', focalLength: 'focal-lengths', focalLengthIn35MmFormat: 'focal-lengths',
};

export const groupAllowsMedia = (group: MediaGroup, mediaType: string) =>
  group.enabled && !group.removed && (group.scope === 'both' || group.scope === mediaType);

export const groupMediaScope = (catalog: GroupCatalog, id: string) => {
  const group = catalog.groups.find(group => group.id === id);
  return group?.enabled && !group.removed ? group.scope : 'none';
};

export const groupPath = (group: Pick<MediaGroup, 'slug'>, value: string) =>
  `/group/${encodeURIComponent(group.slug)}/${encodeURIComponent(value)}`;

export function parseGroupAssignments(input: unknown): GroupAssignments {
  if (typeof input === 'string') {
    if (input.length > 32_000) { throw new Error('Too many group values'); }
    try { input = JSON.parse(input || '{}'); }
    catch { throw new Error('Invalid group values'); }
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid group values');
  }
  const entries = Object.entries(input);
  if (entries.length > 40) { throw new Error('Too many groups'); }
  const result: GroupAssignments = {};
  for (const [id, values] of entries) {
    if (!/^custom-[a-z0-9-]{1,64}$/.test(id) || !Array.isArray(values) ||
      values.length > 50 || values.some(value => typeof value !== 'string' ||
        !value.trim() || ['.', '..'].includes(value.trim()) || value.length > 100 || /[\u0000-\u001f,/\\]/.test(value))) {
      throw new Error('Invalid group values');
    }
    try { values.forEach(value => encodeURIComponent(value)); }
    catch { throw new Error('Invalid group values'); }
    result[id] = [...new Set(values.map(value => value.trim().normalize('NFC')))];
  }
  return result;
}

export function validateGroupCatalog(input: unknown, current: GroupCatalog): MediaGroup[] {
  if (!Array.isArray(input) || input.length > BUILTIN_GROUPS.length + 40 ||
    input.length < BUILTIN_GROUPS.length) { throw new Error('Invalid groups'); }
  const groups: MediaGroup[] = [];
  const ids = new Set<string>(), labels = new Set<string>(), slugs = new Set<string>();
  for (const candidate of input) {
    if (!candidate || typeof candidate !== 'object') { throw new Error('Invalid group'); }
    const { id, slug, scope, source, enabled, removed } = candidate;
    const label = typeof candidate.label === 'string' ? candidate.label.trim().normalize('NFC') : '';
    const builtin = BUILTIN_GROUPS.find(group => group.id === id);
    const old = current.groups.find(group => group.id === id);
    if (builtin && (label !== (old?.label ?? builtin.label) || removed)) {
      throw new Error('Built-in group names are fixed and built-in groups cannot be removed.');
    }
    if (typeof id !== 'string' || !label || label.length > 50 ||
      /[\u0000-\u001f]/.test(label) || typeof slug !== 'string' ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 64 ||
      !['both', 'photo', 'video'].includes(scope) || typeof enabled !== 'boolean' ||
      typeof removed !== 'boolean' || (source !== 'builtin' && source !== 'custom') ||
      (builtin ? source !== 'builtin' || slug !== builtin.slug
        : source !== 'custom' || !/^custom-[a-z0-9-]{1,64}$/.test(id)) ||
      (old && (old.source !== source || old.slug !== slug)) || ids.has(id) ||
      slugs.has(slug) || labels.has(label.toLowerCase())) {
      throw new Error('Use unique group names and addresses. Built-in sources cannot be changed.');
    }
    ids.add(id); slugs.add(slug); labels.add(label.toLowerCase());
    groups.push({ id, slug, label, scope, source, enabled: removed ? false : enabled, removed });
  }
  if (BUILTIN_GROUPS.some(group => !ids.has(group.id)) ||
    current.groups.some(group => !ids.has(group.id))) {
    throw new Error('Remove groups with the Remove control to preserve their media assignments.');
  }
  return groups;
}
