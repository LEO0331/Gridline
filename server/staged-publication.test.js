const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { replaceArtifacts } = require('./staged-publication');
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gridline-staged-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const a=path.join(dir,'full.json'), b=path.join(dir,'overview.json');
  await fs.writeFile(a,'old full');await fs.writeFile(b,'old overview');
  return {dir,a,b,entries:[{path:a,content:'new full'},{path:b,content:'new overview'}]};
}
test('stage failure cannot replace any prior artifact',async t=>{
  const f=await fixture(t);let count=0;
  const io={...fs,writeFile:async(...args)=>{if(++count===2)throw Error('disk full');return fs.writeFile(...args)}};
  await assert.rejects(replaceArtifacts(f.entries,{io}),/disk full/);
  assert.equal(await fs.readFile(f.a,'utf8'),'old full');
  assert.equal(await fs.readFile(f.b,'utf8'),'old overview');
  assert.deepEqual((await fs.readdir(f.dir)).sort(),['full.json','overview.json']);
});
test('second rename failure restores preceding artifact bytes',async t=>{
  const f=await fixture(t);
  const io={...fs,rename:async(from,to)=>{if(to===f.b&&from.endsWith('.stage'))throw Error('rename denied');return fs.rename(from,to)}};
  await assert.rejects(replaceArtifacts(f.entries,{io}),/rename denied/);
  assert.equal(await fs.readFile(f.a,'utf8'),'old full');
  assert.equal(await fs.readFile(f.b,'utf8'),'old overview');
  assert.deepEqual((await fs.readdir(f.dir)).sort(),['full.json','overview.json']);
});
test('an abandoned or active publication lock fails closed without touching evidence',async t=>{
  const f=await fixture(t);await fs.mkdir(f.a+'.publish-lock');
  await assert.rejects(replaceArtifacts(f.entries),/EEXIST/);
  assert.equal(await fs.readFile(f.a,'utf8'),'old full');
  assert.equal(await fs.readFile(f.b,'utf8'),'old overview');
});
test('rollback failure preserves backups and lock for operator recovery',async t=>{
  const f=await fixture(t);
  const io={...fs,rename:async(from,to)=>{if(to===f.b||from.endsWith('.backup'))throw Error('rename denied');return fs.rename(from,to)}};
  await assert.rejects(replaceArtifacts(f.entries,{io}),/recovery files and lock retained/);
  const names=await fs.readdir(f.dir);
  assert.ok(names.includes('full.json.publish-lock'));
  assert.ok(names.some(name=>name.startsWith('full.json.')&&name.endsWith('.backup')));
});
