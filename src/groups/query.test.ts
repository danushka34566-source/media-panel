import { BUILTIN_GROUPS, type GroupCatalog } from '.';
import { withGroupScopes } from './query';
let mockCatalog: GroupCatalog;
jest.mock('./server', () => ({ getGroupCatalog: async () => mockCatalog }));
beforeEach(() => { mockCatalog = { revision: 0, groups: BUILTIN_GROUPS.map(group => ({ ...group })) }; });
it('keeps global feeds unchanged and intersects every selected group', async () => {
  expect(await withGroupScopes({ limit: 12 })).toEqual({ limit: 12 });
  expect((await withGroupScopes({ studio: 'A' })).mediaScope).toBe('video');
  mockCatalog.groups.find(group => group.id === 'tags')!.scope = 'photo';
  expect((await withGroupScopes({ tag: 'A' })).mediaScope).toBe('photo');
  expect((await withGroupScopes({ tag: 'A', studio: 'B' })).mediaScope).toBe('none');
  expect((await withGroupScopes({ tag: 'A', mediaScope: 'video' })).mediaScope).toBe('none');
});
it('excludes disabled and missing groups from public queries but preserves administrative access', async () => {
  mockCatalog.groups.find(group => group.id === 'tags')!.enabled = false;
  expect((await withGroupScopes({ tag: 'A' })).mediaScope).toBe('none');
  expect(await withGroupScopes({ tag: 'A', hidden: 'include' })).toEqual({ tag: 'A', hidden: 'include' });
  expect((await withGroupScopes({ group: { id: 'custom-missing', value: 'A', scope: 'both' } })).mediaScope).toBe('none');
});
it('applies configured favorite scope without changing saved favorites', async () => {
  mockCatalog.groups.find(group => group.id === 'favourites')!.scope = 'video';
  expect((await withGroupScopes({ builtinGroup: 'favourites' })).mediaScope).toBe('video');
});
