const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const { mkdtemp, mkdir, writeFile, readFile, rm } = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');

const builder = createRequire(require.resolve('electron-builder'));
const appBuilder = createRequire(builder.resolve('app-builder-lib'));
const load = resolve => import(pathToFileURL(resolve).href);
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(),'nileframe-packaging-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  return root;
}

test('patched ASAR writes archives from paths with spaces and retains required files',async t=>{
  const root=await fixture(t);const source=path.join(root,'source with spaces');await mkdir(source);
  await writeFile(path.join(source,'main.cjs'),'module.exports = "fixture";');
  const asar=await load(appBuilder.resolve('@electron/asar'));
  const archive=path.join(root,'app.asar');await asar.createPackageWithOptions(source,archive,{});
  assert.equal(asar.extractFile(archive,'main.cjs').toString(),'module.exports = "fixture";');
});

test('patched archive extraction supports the strip option used for downloaded headers',async t=>{
  const root=await fixture(t);const source=path.join(root,'package');const output=path.join(root,'output');
  await mkdir(source);await mkdir(output);await writeFile(path.join(source,'fixture.txt'),'fixture');
  const tar=await load(appBuilder.resolve('tar'));const archive=path.join(root,'headers.tar.gz');
  await tar.c({cwd:root,file:archive,gzip:true},['package']);await tar.x({cwd:output,file:archive,strip:1});
  assert.equal(await readFile(path.join(output,'fixture.txt'),'utf8'),'fixture');
});

test('absolute ignores remain effective when a workspace path contains braces',async t=>{
  const root=await fixture(t);const source=path.join(root,'project-{7,8}');await mkdir(source);
  await writeFile(path.join(source,'keep.txt'),'public');await writeFile(path.join(source,'skip.log'),'fixture only');
  const asarRequire=createRequire(appBuilder.resolve('@electron/asar'));
  const {glob}=await load(asarRequire.resolve('glob'));
  const files=await glob('**/*',{cwd:source,root:source,ignore:['/skip.log'],nodir:true});
  assert.deepEqual(files,['keep.txt']);
});
