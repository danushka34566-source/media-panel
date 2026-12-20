/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { createJob, completeJob, registerJob, readJob, updateJobDetails, openJobEditor, cancelJob } from './jobs';
import { uploadDetails } from './details';

let mockDb: PGlite;
let mockUniqueNames = false;
let mockReferenceCodesEnabled = true;
jest.mock('@/media/reference-code-configuration', () => ({ mediaReferenceCodesEnabled: async () => mockReferenceCodesEnabled }));
let mockTail: Promise<unknown> = Promise.resolve();
const mockQuery = async (text: string, params?: unknown[]) => {
  const result = !params && text.trim().includes(';')
    ? (await mockDb.exec(text)).at(-1)! : await mockDb.query(text, params);
  return { rows: result.rows, rowCount: result.rows.length || result.affectedRows || 0 };
};
jest.mock('@/platforms/postgres', () => ({
  query: (...args: [string, unknown[]?]) => mockQuery(...args),
  sqlInTransaction: (client: unknown) => client,
  withPostgresTransaction: (callback: (client: unknown) => Promise<unknown>) => {
    const run = mockTail.catch(() => undefined).then(async () => {
      await mockDb.exec('BEGIN');
      try { const value = await callback({ query: mockQuery }); await mockDb.exec('COMMIT'); return value; }
      catch (error) { await mockDb.exec('ROLLBACK'); throw error; }
    });
    mockTail = run;
    return run;
  },
}));
jest.mock('@/groups/server', () => ({ getGroupCatalog: async () => ({ groups: [{ id: 'custom-project', source: 'custom', enabled: true, removed: false, scope: 'both' }] }) }));
jest.mock('@/app/config', () => ({ get UNIQUE_MEDIA_NAMES() { return mockUniqueNames; } }));
jest.mock('@/utility/nanoid', () => ({ generateMediaNanoid: () => randomUUID().replaceAll('-','').slice(0,12) }));
jest.mock('@/platforms/storage', () => ({
  generateStorageId: () => randomUUID().replaceAll('-',''),
  sanitizeStorageFileNameBase: (value: string) => value.replace(/[^a-zA-Z0-9._-]/g,'-') || 'upload',
}));
jest.mock('@/db/query', () => ({ safelyQuery: (fn: () => unknown) => fn() }));
jest.mock('@/access/processor-devices', () => ({ assignProcessor: jest.fn(() => true), ensureProcessorDevices: jest.fn() }));
jest.mock('./storage', () => ({
  desktopUploadStorage: () => 'cloudflare-r2',
  finalizeAsset: async (_storage: string, asset: { key: string; size: number }) => ({ size: asset.size, url: `https://storage.test/${asset.key}` }),
}));
jest.mock('@/media/query', () => ({
  insertMediaWithSql: async (media: Record<string, unknown>) => {
    await mockQuery(`INSERT INTO media(id,url,media_type,title,tags,hidden,caption,semantic_description,categories,studio,performers,content_type,exclude_from_feeds,poster_url,preview_url,transcode_status,custom_groups,reference_code)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    ['id','url','mediaType','title','tags','hidden','caption','semanticDescription','categories','studio','performers','contentType','excludeFromFeeds','posterUrl','previewUrl','transcodeStatus','customGroups','referenceCode'].map(key => key === 'customGroups' ? JSON.stringify(media[key] ?? {}) : media[key] ?? null));
    return media.id;
  },
}));

const owner = randomUUID();
const other = randomUUID();
const input = (id = randomUUID()) => ({ id, title: 'Original', originalName: 'Same name.mp4', type: 'video' as const,
  hidden: false, tags: ['original'], albums: [], source: { mime: 'video/mp4' as const, size: 6 } });
const details = (title = 'Edited while uploading') => uploadDetails.parse({ title, caption: 'Caption', tags: 'tag-a,tag-b',
  categories: 'Documentary', studio: 'Studio', performers: 'Person', contentType: 'Film', favorite: 'true',
  hidden: 'true', albums: 'My collection', posterUrl: 'https://storage.test/cover.jpg' });

beforeAll(async () => {
  mockDb = new (globalThis as unknown as { PGliteTest: typeof PGlite }).PGliteTest();
  await mockDb.exec(`
    CREATE TABLE auth_users(id uuid PRIMARY KEY,role text,status text);
    CREATE TABLE nileframe_connector_settings(id boolean PRIMARY KEY,sync_enabled boolean);
    CREATE TABLE media(id text PRIMARY KEY,url varchar(255),media_type text,title text,tags text[],hidden boolean,
      caption text,semantic_description text,categories text[],studio text,performers text[],content_type text[],
      exclude_from_feeds boolean,poster_url text,preview_url text,transcode_status text,reference_code text,custom_groups jsonb DEFAULT '{}'::jsonb,updated_at timestamptz DEFAULT now());
    CREATE UNIQUE INDEX media_reference_code_unique ON media(lower(btrim(reference_code))) WHERE NULLIF(btrim(reference_code),'') IS NOT NULL;
    CREATE TABLE albums(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text,slug text UNIQUE);
    CREATE TABLE album_media(album_id uuid REFERENCES albums(id),media_id text REFERENCES media(id),PRIMARY KEY(album_id,media_id));
  `);
  await createJob(owner,input());
}, 30000);
beforeEach(async () => {
  mockUniqueNames = false;
  await mockDb.exec(`TRUNCATE nileframe_desktop_uploads,auth_users,nileframe_connector_settings,media,albums,album_media CASCADE;
    INSERT INTO auth_users VALUES ('${owner}','admin','active'),('${other}','admin','active');
    INSERT INTO nileframe_connector_settings VALUES (true,true);`);
});
afterAll(async () => { await mockTail.catch(() => undefined); await mockDb.close(); });

it('keeps mutable details separate from the resumable request and registers the latest values once', async () => {
  const file = input();
  await createJob(owner,file);
  await updateJobDetails(owner,file.id,{ revision:0, details:details() });
  expect((await createJob(owner,file)).revision).toBe(1);
  await completeJob(owner,file.id,{ source:[] });
  const result = await registerJob(owner,file.id);
  expect(await registerJob(owner,file.id)).toEqual(result);
  const { rows } = await mockQuery('SELECT * FROM media');
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ title:'Edited while uploading', tags:['tag-a','tag-b','favs'], hidden:true,
    caption:'Caption', studio:'Studio', categories:['Documentary'], transcode_status:'pending' });
  expect((await mockQuery('SELECT * FROM album_media')).rows).toHaveLength(1);
});

it('retains edits on either side of registration without overwriting processor state', async () => {
  const file = input(); await createJob(owner,file); await completeJob(owner,file.id,{source:[]});
  await Promise.all([registerJob(owner,file.id),updateJobDetails(owner,file.id,{revision:0,details:details('After registration')})]);
  await mockQuery('UPDATE media SET transcode_status=\'ready\',poster_url=\'https://storage.test/generated.jpg\',preview_url=\'https://storage.test/generated.mp4\'');
  await updateJobDetails(owner,file.id,{revision:1,details:details('Second edit')});
  expect((await mockQuery('SELECT title,transcode_status,url,poster_url,preview_url FROM media')).rows[0]).toMatchObject({title:'Second edit',transcode_status:'ready',poster_url:'https://storage.test/generated.jpg',preview_url:'https://storage.test/generated.mp4'});
});

it('rejects stale edits, permits identical network retries, then seals the draft before normal editing', async () => {
  const file = input(); await createJob(owner,file);
  await expect(updateJobDetails(owner,file.id,{revision:1,details:details()})).rejects.toMatchObject({code:'details_changed'});
  const first = await updateJobDetails(owner,file.id,{revision:0,details:details()});
  expect((await updateJobDetails(owner,file.id,{revision:0,details:details()})).revision).toBe(first.revision);
  await expect(updateJobDetails(owner,file.id,{revision:0,details:details('Stale')})).rejects.toMatchObject({code:'details_changed'});
  await completeJob(owner,file.id,{source:[]}); const {mediaId} = await registerJob(owner,file.id);
  expect(await openJobEditor(owner,file.id,1)).toEqual({path:`/admin/media/${mediaId}/edit`});
  await mockQuery('UPDATE media SET title=$1 WHERE id=$2',['Normal editor',mediaId]);
  await expect(updateJobDetails(owner,file.id,{revision:1,details:details('Late autosave')})).rejects.toMatchObject({code:'editor_opened'});
  expect((await mockQuery('SELECT title FROM media')).rows[0]).toEqual({title:'Normal editor'});
});

it('preserves a stable filename per job and isolates simultaneous uploads with identical names', async () => {
  const a = input(), b = input(); await Promise.all([createJob(owner,a),createJob(owner,b)]);
  const objects = (await mockQuery('SELECT object_key FROM nileframe_desktop_uploads ORDER BY id')).rows as {object_key:string}[];
  expect(new Set(objects.map(row => row.object_key)).size).toBe(2);
  expect(objects.every(row => row.object_key.endsWith('/Same-name.mp4'))).toBe(true);
  await createJob(owner,a);
  expect((await mockQuery('SELECT object_key FROM nileframe_desktop_uploads ORDER BY id')).rows).toEqual(objects);
});

it('retains dots in titles sent by older clients without an original filename', async () => {
  await createJob(owner,{...input(),originalName:undefined,title:'Episode 1.2'});
  const {rows}=await mockQuery('SELECT object_key FROM nileframe_desktop_uploads');
  expect((rows[0] as {object_key:string}).object_key).toMatch(/\/Episode-1\.2\.mp4$/);
});

it('uses a unique suffix when configured, without changing it on resume', async () => {
  mockUniqueNames = true;
  const file = input(); await createJob(owner,file);
  const before = (await mockQuery('SELECT object_key FROM nileframe_desktop_uploads')).rows;
  expect((before[0] as {object_key:string}).object_key).toMatch(/Same-name-[a-f0-9]+\.mp4$/);
  await createJob(owner,file);
  expect((await mockQuery('SELECT object_key FROM nileframe_desktop_uploads')).rows).toEqual(before);
});

it('registers long storage URLs without truncating their filenames on older schemas',async()=>{
  const file=input();await createJob(owner,file);await completeJob(owner,file.id,{source:[]});
  const url='https://storage.test/desktop/'+file.id+'/'+('a'.repeat(240))+'.mp4';
  await mockQuery('UPDATE nileframe_desktop_uploads SET object_url=$2 WHERE id=$1',[file.id,url]);
  const {mediaId}=await registerJob(owner,file.id);
  expect((await mockQuery('SELECT url FROM media WHERE id=$1',[mediaId])).rows[0]).toEqual({url});
});

it('enforces ownership, revocation, connector state, cancelled jobs and transfer immutability', async () => {
  const file=input(); await createJob(owner,file);
  await expect(readJob(other,file.id)).rejects.toMatchObject({status:404});
  await expect(updateJobDetails(other,file.id,{revision:0,details:details()})).rejects.toMatchObject({status:404});
  await expect(createJob(owner,{...file,source:{...file.source,size:7}})).rejects.toMatchObject({code:'upload_mismatch'});
  await mockQuery('UPDATE auth_users SET role=\'user\' WHERE id=$1',[owner]);
  await expect(updateJobDetails(owner,file.id,{revision:0,details:details()})).rejects.toMatchObject({status:403});
  await mockQuery('UPDATE auth_users SET role=\'admin\' WHERE id=$1',[owner]);
  await mockQuery('UPDATE nileframe_connector_settings SET sync_enabled=false');
  await expect(updateJobDetails(owner,file.id,{revision:0,details:details()})).rejects.toMatchObject({status:403});
  await mockQuery('UPDATE nileframe_connector_settings SET sync_enabled=true');
  await cancelJob(owner,file.id);
  await expect(updateJobDetails(owner,file.id,{revision:0,details:details()})).rejects.toMatchObject({code:'upload_closed'});
});

it('persists custom groups from the uploading draft through registration and later edits', async () => {
  const file = input(); await createJob(owner, file);
  const first = { ...details(), customGroups: JSON.stringify({ 'custom-project': ['Travel'] }) };
  await updateJobDetails(owner, file.id, { revision: 0, details: first });
  await completeJob(owner, file.id, { source: [] });
  const { mediaId } = await registerJob(owner, file.id);
  expect((await mockQuery('SELECT custom_groups FROM media WHERE id=$1', [mediaId])).rows[0])
    .toEqual({ custom_groups: { 'custom-project': ['Travel'] } });
  await updateJobDetails(owner, file.id, { revision: 1, details: { ...first, customGroups: JSON.stringify({ 'custom-project': ['Work'] }) } });
  expect((await mockQuery('SELECT custom_groups FROM media WHERE id=$1', [mediaId])).rows[0])
    .toEqual({ custom_groups: { 'custom-project': ['Work'] } });
  await mockQuery('UPDATE media SET custom_groups=$2 WHERE id=$1', [mediaId, JSON.stringify({ 'custom-project': ['Updated elsewhere'] })]);
  await updateJobDetails(owner, file.id, { revision: 2, details: { ...first, title: 'Only the title changed', customGroups: JSON.stringify({ 'custom-project': ['Work'] }) } });
  expect((await mockQuery('SELECT custom_groups FROM media WHERE id=$1', [mediaId])).rows[0])
    .toEqual({ custom_groups: { 'custom-project': ['Updated elsewhere'] } });
});

it('retains a reference code across registration and older draft clients, and clears it explicitly', async () => {
  const file = input();
  await createJob(owner, file);
  await updateJobDetails(owner, file.id, { revision: 0, details: { ...details(), referenceCode: '  0007-AB  ' } });
  // An older client updates another field before registration.
  await updateJobDetails(owner, file.id, { revision: 1, details: details('Older client') });
  await completeJob(owner, file.id, { source: [] });
  const { mediaId } = await registerJob(owner, file.id);
  expect((await mockQuery('SELECT reference_code FROM media WHERE id=$1', [mediaId])).rows[0])
    .toEqual({ reference_code: '0007-AB' });
  await updateJobDetails(owner, file.id, { revision: 2, details: details('After registration') });
  expect((await mockQuery('SELECT reference_code FROM media WHERE id=$1', [mediaId])).rows[0])
    .toEqual({ reference_code: '0007-AB' });
  await updateJobDetails(owner, file.id, { revision: 3, details: { ...details(), referenceCode: '' } });
  expect((await mockQuery('SELECT reference_code FROM media WHERE id=$1', [mediaId])).rows[0])
    .toEqual({ reference_code: null });
});

it('rejects an assigned reference code without committing the draft edit', async () => {
  const first = input(), second = input();
  await createJob(owner, first);
  await updateJobDetails(owner, first.id, { revision: 0, details: { ...details(), referenceCode: 'MOV-001' } });
  await completeJob(owner, first.id, { source: [] });
  await registerJob(owner, first.id);
  await createJob(owner, second);
  await expect(updateJobDetails(owner, second.id, { revision: 0, details: { ...details(), referenceCode: 'mov-001' } }))
    .rejects.toThrow('already assigned');
  expect((await readJob(owner, second.id)).revision).toBe(0);
  await updateJobDetails(owner, second.id, { revision: 0, details: { ...details(), referenceCode: 'MOV-002' } });
  await completeJob(owner, second.id, { source: [] });
  await registerJob(owner, second.id);
  expect((await mockQuery('SELECT reference_code FROM media ORDER BY reference_code')).rows)
    .toEqual([{ reference_code: 'MOV-001' }, { reference_code: 'MOV-002' }]);
});

it('preserves a saved draft code while disabled even if a stale editor tries to clear it', async () => {
  const file = input(); await createJob(owner, file);
  await updateJobDetails(owner, file.id, { revision: 0, details: { ...details(), referenceCode: 'KEEP-001' } });
  try {
    mockReferenceCodesEnabled = false;
    await updateJobDetails(owner, file.id, { revision: 1, details: { ...details('Updated title'), referenceCode: '' } });
    await completeJob(owner, file.id, { source: [] });
    const { mediaId } = await registerJob(owner, file.id);
    expect((await mockQuery('SELECT reference_code FROM media WHERE id=$1', [mediaId])).rows[0])
      .toEqual({ reference_code: 'KEEP-001' });
    await updateJobDetails(owner, file.id, { revision: 2, details: { ...details(), referenceCode: 'REPLACE-001' } });
    expect((await mockQuery('SELECT reference_code FROM media WHERE id=$1', [mediaId])).rows[0])
      .toEqual({ reference_code: 'KEEP-001' });
  } finally { mockReferenceCodesEnabled = true; }
});
