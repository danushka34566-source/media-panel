import { BUILTIN_GROUPS } from '.';
import { convertMediaFormWithGroups } from './media';
let mockPhotoOnly = true;
jest.mock('./server', () => ({ getGroupCatalog: async () => ({ revision: 0, groups: BUILTIN_GROUPS.map(group => ({ ...group,
  ...(group.id === 'tags' ? { scope: mockPhotoOnly ? 'photo' : 'both' } : {}),
})) }) }));
jest.mock('@/media/query', () => ({ getMedia: async () => ({ id: '100000000001', tags: ['LegacyCase'], customGroups: {} }) }));
jest.mock('@/media/form', () => ({ convertFormDataToMediaDbInsert: () => ({ id: '100000000001', mediaType: 'video', title: 'Edited title', tags: ['legacycase'] }) }));
it('retains unavailable built-in metadata exactly while saving other fields', async () => {
  mockPhotoOnly = true;
  const form = new FormData(); form.set('customGroups', '{}');
  expect(await convertMediaFormWithGroups(form)).toMatchObject({ title: 'Edited title', tags: ['LegacyCase'] });
});
it('continues normal field normalization when the group is available', async () => {
  mockPhotoOnly = false;
  const form = new FormData(); form.set('customGroups', '{}');
  expect(await convertMediaFormWithGroups(form)).toMatchObject({ title: 'Edited title', tags: ['legacycase'] });
});
