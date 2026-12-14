import { selectOrderedSortAction, selectShuffleAction, rotateShuffleSeedAction } from '@/media/sort/shuffle-actions';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { setMediaSortPreferenceAction } from '@/auth/actions';
import { getEffectiveMediaSortOptions } from '@/media/sort/preference';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
  headers: jest.fn(),
}));
jest.mock('next/navigation', () => ({ redirect: jest.fn() }));
jest.mock('next/server', () => ({ after: jest.fn(), connection: jest.fn(async () => {}) }));
jest.mock('../src/auth/server', () => ({ auth: jest.fn(async () => null) }));
jest.mock('../src/auth/actions', () => ({ setMediaSortPreferenceAction: jest.fn(async () => {}) }));
jest.mock('../src/app/path', () => ({
  PARAM_SORT_TYPE_SHUFFLE: 'shuffle',
  PARAM_SORT_TYPE_UPLOADED_AT: 'uploaded-at',
  PARAM_SORT_ORDER_DESCENDING: 'descending',
  PARAM_SORT_ORDER_ASCENDING: 'ascending',
}));
jest.mock('../src/app/config', () => ({
  USER_DEFAULT_SORT_BY: 'createdAt',
  USER_DEFAULT_SORT_OPTIONS: { sortBy: 'createdAt', sortWithPriority: false },
}));

it('reuses an existing order when selecting Shuffle and rotates only on the explicit reload action', async () => {
  const values = new Map<string,string>();
  const cookiesSet = jest.fn((name:string,value:string)=>values.set(name,value));
  jest.mocked(cookies).mockResolvedValue({ get: (name:string)=>({value:values.get(name)}), set: cookiesSet } as unknown as Awaited<ReturnType<typeof cookies>>);
  jest.mocked(headers).mockResolvedValue(new Headers({ origin: 'https://media.example' }));
  await selectShuffleAction('/full/shuffle');
  const initialSeed = values.get('media-shuffle-seed');
  await selectShuffleAction('/full/shuffle');
  expect(values.get('media-shuffle-seed')).toBe(initialSeed);
  expect(cookiesSet.mock.calls.filter(([name]) => name === 'media-shuffle-seed')).toHaveLength(1);
  expect(cookiesSet).toHaveBeenCalledWith('media-shuffle-seed', expect.stringMatching(/^[0-9a-f]{32}$/),
    { httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  expect(cookiesSet.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(redirect).mock.invocationCallOrder[0]);
  expect(redirect).toHaveBeenCalledWith('/full/shuffle');

  await rotateShuffleSeedAction();
  expect(values.get('media-shuffle-seed')).not.toBe(initialSeed);
  const writes=cookiesSet.mock.calls.length;
  await expect(selectShuffleAction('/other')).rejects.toThrow('Invalid Shuffle route');
  expect(cookiesSet).toHaveBeenCalledTimes(writes);
});

it('persists the selected ordered sort and redirects to the clean feed', async () => {
  const cookiesSet = jest.fn();
  jest.mocked(cookies).mockResolvedValue({ set: cookiesSet } as unknown as Awaited<ReturnType<typeof cookies>>);
  jest.mocked(headers).mockResolvedValue(new Headers({ origin: 'https://media.example' }));
  await selectOrderedSortAction('/grid/uploaded-at/ascending');
  expect(cookiesSet).toHaveBeenCalledTimes(1);
  expect(cookiesSet).toHaveBeenCalledWith('media-sort', 'createdAtAsc', expect.objectContaining({ httpOnly: true }));
  expect(setMediaSortPreferenceAction).toHaveBeenLastCalledWith('createdAtAsc');
  expect(redirect).toHaveBeenLastCalledWith('/grid');
  jest.mocked(cookies).mockResolvedValue({
    get: () => ({ value: cookiesSet.mock.calls[0][1] }),
  } as unknown as Awaited<ReturnType<typeof cookies>>);
  await expect(getEffectiveMediaSortOptions()).resolves.toEqual({
    sortBy: 'createdAtAsc', sortWithPriority: false,
  });
  await expect(selectOrderedSortAction('/outside/uploaded-at/ascending')).rejects.toThrow('Invalid ordered sort route');
});
