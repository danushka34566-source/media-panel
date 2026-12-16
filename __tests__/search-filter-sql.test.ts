/** @jest-environment ./test/pglite-environment.cjs */
import type { PGlite } from '@electric-sql/pglite';
import { getWheresFromOptions, type MediaQueryOptions } from '@/db';
import { matchesSearchText } from '@/utility/search';
import { parameterize } from '@/utility/string';

let db: PGlite;
beforeAll(async()=>{
  db=new (globalThis as unknown as {PGliteTest:typeof PGlite}).PGliteTest();
  await db.exec(`CREATE TABLE media(id text,url text,title text,caption text,semantic_description text,tags text[],categories text[],
    studio text,content_type text[],performers text[],make text,model text,lens_make text,lens_model text,film text,custom_groups jsonb DEFAULT '{}'::jsonb,
    location_name text,media_type text,extension text,taken_at_naive timestamp,hidden boolean,exclude_from_feeds boolean,
    created_at timestamptz,updated_at timestamptz,taken_at timestamptz,aspect_ratio real,focal_length real);`);
},30000);
beforeEach(async()=>{await db.exec('TRUNCATE media');});
afterAll(async()=>{await db.close();});
const insert=async(id:string,title:string,values:Record<string,unknown>={})=>{
  const columns=['id','url','title',...Object.keys(values)];
  await db.query(`INSERT INTO media(${columns.join(',')}) VALUES(${columns.map((_,i)=>'$'+(i+1)).join(',')})`,
    [id,`https://storage.test/${id}.mp4`,title,...Object.values(values)]);
};
const find=async(options:MediaQueryOptions)=>{
  const {wheres,wheresValues}=getWheresFromOptions(options);
  return (await db.query<{id:string}>(`SELECT id FROM media ${wheres} ORDER BY id`,wheresValues)).rows.map(x=>x.id);
};

it('searches custom values without matching internal group identifiers', async () => {
  await insert('grouped', 'A photo', { custom_groups: JSON.stringify({ 'custom-project': ['Moon voyage', '100%'] }) });
  expect(await find({ query: 'voyage moon' })).toEqual(['grouped']);
  expect(await find({ query: '100%' })).toEqual(['grouped']);
  expect(await find({ query: 'custom-project' })).toEqual([]);
});

it.each(['100%','scene_1','C:\\clips','R&D',"O'Brien",'猫'])('treats %s as literal text with safe parameters',async text=>{
  await insert('a',text);await insert('b','100percent sceneX1 C:clips R and D OBrien other');
  expect(await find({query:text})).toEqual(['a']);
});
it('matches all terms across fields in any order and respects hidden/feed boundaries',async()=>{
  await insert('a','Night',{categories:['science-fiction'],performers:['Jane Doe']});
  await insert('b','Night',{categories:['science-fiction'],performers:['Jane Doe'],hidden:true});
  await insert('c','Night',{categories:['science-fiction'],performers:['Jane Doe'],exclude_from_feeds:true});
  expect(await find({query:'DOE night fiction science',excludeFromFeeds:true})).toEqual(['a']);
  expect(await find({query:'DOE night fiction science',hidden:'include',excludeFromFeeds:true})).toEqual(['a','b']);
  expect(matchesSearchText('Categories science-fiction','fiction science')).toBe(true);
});
it('uses exact selected content types rather than substring, wildcard or array serialization matches',async()=>{
  await insert('a','Art',{content_type:['art','documentary']});
  await insert('b','Cartoon',{content_type:['cartoon']});
  await insert('c','None');
  expect(await find({contentType:'art'})).toEqual(['a']);
  expect(await find({contentType:'%'})).toEqual([]);
});
it('combines filters with correctly numbered parameters and does not lose the cursor window',async()=>{
  await insert('a','Moon',{categories:['science-fiction'],tags:['space'],studio:'Studio',content_type:['film']});
  await insert('b','Moon',{categories:['science-fiction'],tags:['space'],studio:'Different',content_type:['film']});
  expect(await find({query:'moon',category:'science-fiction',tag:'space',studio:'Studio',contentType:'film'})).toEqual(['a']);
  const {wheres,wheresValues}=getWheresFromOptions({query:'moon',excludeIds:['a']});
  expect((await db.query<{id:string}>(`SELECT id FROM media ${wheres} ORDER BY id LIMIT $3 OFFSET $4`,[...wheresValues,1,0])).rows.map(x=>x.id)).toEqual(['b']);
});

it.each(["Maker's", 'Sony (Alpha)', 'Canon:EOS', 'A/B + C', 'X_100—V', 'Name\tModel', 'C:\\Lens'])('matches camera and lens route slugs for %s',async name=>{
  await insert('a','Camera',{make:name,model:name,lens_make:name,lens_model:name});
  await insert('b','Different',{make:'Different',model:'Different',lens_make:'Different',lens_model:'Different'});
  expect(await find({camera:{make:parameterize(name),model:parameterize(name)}})).toEqual(['a']);
  expect(await find({lens:{make:parameterize(name),model:parameterize(name)}})).toEqual(['a']);
});
it.each([null,'','  '])('matches lenses without a recorded make: %s',async lensMake=>{
  await insert('a','Lens',{lens_make:lensMake,lens_model:'50mm F/1.8'});
  await insert('b','Different',{lens_make:'Different',lens_model:'50mm F/1.8'});
  expect(await find({lens:{model:'50mm-f1.8'}})).toEqual(['a']);
});
