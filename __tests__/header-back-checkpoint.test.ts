import { readHeaderBackCheckpoint, saveHeaderBackCheckpoint } from '@/utility/header-back-checkpoint';

afterEach(() => { localStorage.clear(); jest.restoreAllMocks(); });

it('retains only Back availability for the exact browser entry across temporary storage loss', () => {
  saveHeaderBackCheckpoint(['legacy-entry', 'native-entry'], true);
  sessionStorage.clear();
  expect(readHeaderBackCheckpoint(['legacy-entry'])).toBe(true);
  expect(readHeaderBackCheckpoint(['native-entry'])).toBe(true);
  expect(readHeaderBackCheckpoint(['unrelated-entry'])).toBeUndefined();
  const value = JSON.parse(localStorage.getItem('media-panel:header-back:v1:legacy-entry')!);
  expect(Object.keys(value).sort()).toEqual(['at', 'back', 'version']);
  saveHeaderBackCheckpoint(['legacy-entry', 'native-entry'], false);
  expect(readHeaderBackCheckpoint(['legacy-entry'])).toBe(false);
});

it('skips corrupt records and tolerates unavailable or full storage', () => {
  saveHeaderBackCheckpoint(['native-entry'], true);
  localStorage.setItem('media-panel:header-back:v1:broken', '{invalid');
  expect(readHeaderBackCheckpoint(['broken', 'native-entry'])).toBe(true);
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  expect(() => saveHeaderBackCheckpoint(['other'], true)).not.toThrow();
  expect(readHeaderBackCheckpoint(['native-entry'])).toBe(true);
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(readHeaderBackCheckpoint(['native-entry'])).toBeUndefined();
});

it('bounds persistent metadata while keeping the current entry and unrelated settings', () => {
  let now = 1000;
  jest.spyOn(Date, 'now').mockImplementation(() => ++now);
  localStorage.setItem('app:wide-grid', '1');
  for (let index = 0; index < 400; index++) saveHeaderBackCheckpoint([`entry-${index}`], true);
  expect(localStorage.length).toBeLessThanOrEqual(288);
  expect(readHeaderBackCheckpoint(['entry-0'])).toBeUndefined();
  expect(readHeaderBackCheckpoint(['entry-399'])).toBe(true);
  expect(localStorage.getItem('app:wide-grid')).toBe('1');
});
