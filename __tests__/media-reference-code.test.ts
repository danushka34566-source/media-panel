/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { createMediaTable, insertMedia, updateMedia, getMediaPage, assertMediaReferenceCodeAvailable, consolidateDuplicateMediaRecords, cleanupExactDuplicateMediaRecords } from '@/media/query';
import { safelyQuery } from '@/db/query';
import { MIGRATIONS } from '@/db/migration';
import { getKeywordsForMedia, parseMediaFromDb, type MediaDbInsert, type MediaDb } from '@/media';
import { convertFormDataToMediaDbInsert, FORM_METADATA_ENTRIES } from '@/media/form';
import { normalizeMediaReferenceCode, referenceCodeActionError, MEDIA_REFERENCE_CODE_CONFLICT } from '@/media/reference-code';
import { convertMediaFormWithGroups } from '@/groups/media';

let mockDb: PGlite;
const mockQuery = async (text: string, params: unknown[] = []) => {
  const result = !params.length && text.includes(';')
    ? (await mockDb.exec(text)).at(-1)!
    : await mockDb.query(text, params.map(value => value ?? null));
  return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string, unknown[]?]) => mockQuery(...args),
  sql: (parts: TemplateStringsArray, ...values: unknown[]) =>
    mockQuery(parts.reduce((text, part, index) => text + (index ? `$${index}` : '') + part, ''), values),
  withPostgresTransaction: async (run: (client: unknown) => Promise<unknown>) => {
    await mockDb.exec('BEGIN');
    try { const result = await run({ query: mockQuery }); await mockDb.exec('COMMIT'); return result; }
    catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
  },
}));
// The browser audit exercises the real ESM package. Keep its equivalent
// shallow SQL-column conversion available to Jest's CommonJS loader here.
jest.mock('camelcase-keys', () => ({
  __esModule: true,
  default: (value: Record<string, unknown>) => Object.fromEntries(Object.entries(value)
    .map(([key, field]) => [key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), field])),
}));
jest.mock('@/app/config', () => ({
  ADMIN_SQL_DEBUG_ENABLED: false, USER_DEFAULT_SORT_BY: 'takenAt',
  getBaseUrl: () => 'https://fixture.test',
}));
jest.mock('@/media/storage/virtual', () => ({ isVirtualStorageVideoId: () => false }));
jest.mock('@/platforms/storage', () => ({}));
jest.mock('@/utility/nanoid', () => ({ generateMediaNanoid: () => '100000000099' }));

const media = (id: string, code?: string | null): MediaDbInsert => ({
  id, url: `https://fixture.test/${id}.mp4`, extension: 'mp4',
  mediaType: 'video', title: 'A video', aspectRatio: 16 / 9,
  takenAt: '2026-12-20T12:00:00Z', takenAtNaive: '2026-12-20T12:00:00',
  referenceCode: code,
});

it('ignores a disabled reference field from a stale panel editor without mutating its form', async () => {
  const previous = process.env.PANEL_MEDIA_REFERENCE_CODES_ENABLED;
  try {
    process.env.PANEL_MEDIA_REFERENCE_CODES_ENABLED = '0';
    const form = new FormData();
    form.set('title', 'Title only');
    form.set('referenceCode', 'Old editor value');
    const result = await convertMediaFormWithGroups(form);
    expect(result.referenceCode).toBeUndefined();
    expect(result.title).toBe('Title only');
    expect(form.get('referenceCode')).toBe('Old editor value');
  } finally {
    if (previous === undefined) delete process.env.PANEL_MEDIA_REFERENCE_CODES_ENABLED;
    else process.env.PANEL_MEDIA_REFERENCE_CODES_ENABLED = previous;
  }
});
beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await createMediaTable();
  await mockDb.exec(`CREATE TABLE album_media (
    album_id text NOT NULL,media_id varchar(12) REFERENCES media(id) ON DELETE CASCADE,
    sort_order integer,PRIMARY KEY(album_id,media_id)
  )`);
}, 30000);
beforeEach(async () => { await mockDb.exec('TRUNCATE media CASCADE'); });
afterAll(async () => { await mockDb?.close(); });

it('preserves the exact code, including leading zeroes, separately from the ID and title', async () => {
  await insertMedia(media('100000000001', '  0007-AB  '));
  expect((await mockQuery('SELECT id,title,reference_code FROM media')).rows[0])
    .toEqual({ id: '100000000001', title: 'A video', reference_code: '0007-AB' });
});

it('preserves a code through worker upserts and updates that omit it, and allows explicit clearing', async () => {
  const original = media('100000000001', 'VID-001');
  await insertMedia(original);
  await insertMedia({ ...media('100000000002'), url: original.url });
  await insertMedia({ ...media('100000000002', null), url: original.url });
  await updateMedia({ ...media(original.id), title: 'New title' });
  expect((await mockQuery('SELECT reference_code FROM media')).rows).toEqual([{ reference_code: 'VID-001' }]);
  await updateMedia({ ...media(original.id), referenceCode: null });
  await insertMedia(media('100000000002', 'vid-001'));
  expect((await mockQuery('SELECT reference_code FROM media WHERE id=$1', [original.id])).rows[0])
    .toEqual({ reference_code: null });
});

it('enforces case-insensitive uniqueness in the database while allowing multiple empty codes', async () => {
  await insertMedia(media('100000000001', 'MOV-007'));
  const report = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await expect(insertMedia(media('100000000002', '  mov-007 ')))
      .rejects.toMatchObject({ code: '23505', constraint: 'media_reference_code_unique' });
  } finally { report.mockRestore(); }
  await insertMedia(media('100000000002'));
  await insertMedia(media('100000000003', '   '));
  expect((await mockQuery('SELECT id FROM media')).rows).toHaveLength(3);
  await expect(assertMediaReferenceCodeAvailable('MOV-007', '100000000001')).resolves.toBeUndefined();
  await expect(assertMediaReferenceCodeAvailable('mov-007')).rejects.toThrow(MEDIA_REFERENCE_CODE_CONFLICT);
});

it('finds literal reference codes through the existing media search with visibility filters intact', async () => {
  await insertMedia(media('100000000001', 'MV_0007'));
  await insertMedia({ ...media('100000000002', 'MV_0007-PRIVATE'), hidden: true });
  const page = await getMediaPage({ query: 'MV_0007', limit: 10, sortBy: 'takenAt' });
  expect(page.photos.map(item => item.id)).toEqual(['100000000001']);
  expect(page.photos[0].referenceCode).toBe('MV_0007');
  expect(getKeywordsForMedia(page.photos[0])).toContain('mv_0007');
});

it('upgrades an existing table without changing its media and can repeat the migration safely', async () => {
  await insertMedia(media('100000000001'));
  await mockDb.exec('ALTER TABLE media DROP COLUMN reference_code');
  await safelyQuery(() => mockQuery('SELECT reference_code FROM media'), 'referenceCodeMigration');
  const migration = MIGRATIONS.find(item => item.label === '17: Media Reference Codes')!;
  await migration.run();
  await migration.run();
  expect((await mockQuery('SELECT id,reference_code FROM media')).rows)
    .toEqual([{ id: '100000000001', reference_code: null }]);
  const indexes = await mockQuery("SELECT indexname FROM pg_indexes WHERE indexname='media_reference_code_unique'");
  expect(indexes.rows).toHaveLength(1);
});

it('distinguishes clearing a form field from an older client omitting it', () => {
  expect(convertFormDataToMediaDbInsert({ referenceCode: '  0001-X  ' }).referenceCode).toBe('0001-X');
  expect(convertFormDataToMediaDbInsert({ referenceCode: '' }).referenceCode).toBeNull();
  expect(convertFormDataToMediaDbInsert({ title: 'Title only' }).referenceCode).toBeUndefined();
  const field = FORM_METADATA_ENTRIES().find(([key]) => key === 'referenceCode')![1];
  expect(field.shouldHide?.({ mediaType: 'video' })).toBe(false);
  expect(field.shouldHide?.({ mediaType: 'photo' })).toBe(true);
  expect(() => normalizeMediaReferenceCode('A\nB')).toThrow('single-line');
  expect(() => normalizeMediaReferenceCode('A'.repeat(256))).toThrow('255');
  expect(referenceCodeActionError({ code: '23505', constraint: 'media_reference_code_unique' }))
    .toBe(MEDIA_REFERENCE_CODE_CONFLICT);
  expect(referenceCodeActionError({ code: '23505', constraint: 'media_url_unique' })).toBeUndefined();
});

it('retains the code in both full and lightweight media records', async () => {
  await insertMedia(media('100000000001', '0007-AB'));
  const raw = (await mockQuery('SELECT * FROM media')).rows[0] as unknown as MediaDb;
  expect(parseMediaFromDb(raw).referenceCode).toBe('0007-AB');
  expect(parseMediaFromDb(raw, 'card').referenceCode).toBe('0007-AB');
});

it('transfers a code during canonical consolidation and refuses to discard two distinct codes', async () => {
  await insertMedia(media('100000000001'));
  await insertMedia(media('100000000002', 'KEEP-007'));
  await mockQuery('INSERT INTO album_media VALUES ($1,$2,$3)', ['album', '100000000002', 7]);
  await consolidateDuplicateMediaRecords('100000000001', ['100000000002']);
  expect((await mockQuery('SELECT id,reference_code FROM media')).rows)
    .toEqual([{ id: '100000000001', reference_code: 'KEEP-007' }]);
  expect((await mockQuery('SELECT * FROM album_media')).rows)
    .toEqual([{ album_id: 'album', media_id: '100000000001', sort_order: 7 }]);
  await insertMedia(media('100000000002', 'OTHER-008'));
  await expect(consolidateDuplicateMediaRecords('100000000001', ['100000000002']))
    .rejects.toThrow('different reference codes');
  expect((await mockQuery('SELECT id FROM media')).rows).toHaveLength(2);
  expect((await mockQuery('SELECT * FROM album_media')).rows)
    .toEqual([{ album_id: 'album', media_id: '100000000001', sort_order: 7 }]);
});

it('never removes a coded duplicate when the proposed canonical record is missing', async () => {
  await insertMedia(media('100000000002', 'KEEP-007'));
  const report = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    await expect(consolidateDuplicateMediaRecords('100000000001', ['100000000002']))
      .rejects.toThrow('record to keep was not found');
  } finally { report.mockRestore(); }
  expect((await mockQuery('SELECT id,reference_code FROM media')).rows)
    .toEqual([{ id: '100000000002', reference_code: 'KEEP-007' }]);
});

it('keeps the coded record during legacy URL cleanup and refuses ambiguous coded duplicates', async () => {
  await mockDb.exec('ALTER TABLE media DROP CONSTRAINT IF EXISTS media_url_key; ALTER TABLE media DROP CONSTRAINT IF EXISTS media_url_unique;');
  await mockQuery(`INSERT INTO media(id,url,extension,media_type,taken_at,taken_at_naive,reference_code)
    VALUES ('100000000001','https://fixture.test/shared.mp4','mp4','video',now(),'2026-12-20T12:00:00','ONE'),
    ('100000000002','https://fixture.test/shared.mp4','mp4','video',now(),'2026-12-20T12:00:00','TWO')`);
  const report = jest.spyOn(console, 'log').mockImplementation(() => {});
  try { await expect(cleanupExactDuplicateMediaRecords()).rejects.toThrow('Resolve different reference codes'); }
  finally { report.mockRestore(); }
  expect((await mockQuery('SELECT id FROM media')).rows).toHaveLength(2);
  await mockQuery('UPDATE media SET reference_code=NULL WHERE id=$1', ['100000000001']);
  await cleanupExactDuplicateMediaRecords();
  expect((await mockQuery('SELECT id,reference_code FROM media')).rows)
    .toEqual([{ id: '100000000002', reference_code: 'TWO' }]);
});
