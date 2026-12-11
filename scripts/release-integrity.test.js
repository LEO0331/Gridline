const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createReleaseManifest,verifyRelease,smokeWithRetry,LIMITS,REQUIRED,MANIFEST,sha256}=require('./release-integrity');
const revision='a'.repeat(40),base='https://example.com/Gridline/';
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'gridline-release-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const write=(name,bytes)=>{const target=path.join(root,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes)};
  for(const name of REQUIRED)write(name,name.endsWith('.html')?'<html>fixture</html>':'{}');
  write('static/js/main.123.js','console.log("fixture");');
  write('asset-manifest.json',JSON.stringify({entrypoints:['static/js/main.123.js']}));
  write('static/js/main.123.js.map','{}');
  const read=async url=>{const name=url.pathname.slice('/Gridline/'.length)||'index.html';const type=name.endsWith('.json')?'application/json':name.endsWith('.js')?'application/javascript':'text/html';return new Response(fs.readFileSync(path.join(root,name)),{headers:{'content-type':type}});};
  return {root,write,read};
}
test('manifest deterministic and verifies exact deployed root, chunks and data',async t=>{
  const f=fixture(t);const a=createReleaseManifest(f.root,revision),b=createReleaseManifest(f.root,revision);
  assert.equal(a.digest,b.digest);assert.equal(a.manifest.files.some(row=>row.path.endsWith('.map')),false);
  assert.equal((await verifyRelease({base,revision,digest:a.digest,read:f.read})).files,a.manifest.files.length);
});
test('stale manifest, stale data, wrong MIME and excess body fail closed',async t=>{
  const f=fixture(t);const {digest}=createReleaseManifest(f.root,revision);
  await assert.rejects(verifyRelease({base,revision,digest:'b'.repeat(64),read:f.read}),/digest mismatch/);
  f.write('data/dashboard-overview.json','[]');
  await assert.rejects(verifyRelease({base,revision,digest,read:f.read}),/byte\/digest mismatch/);
  f.write('data/dashboard-overview.json','{}');
  await assert.rejects(verifyRelease({base,revision,digest,read:url=>url.pathname.endsWith('.js')?new Response('html',{headers:{'content-type':'text/html'}}):f.read(url)}),/Unexpected MIME/);
  await assert.rejects(verifyRelease({base,revision,digest,read:url=>url.pathname.endsWith('event-review.json')?new Response('too long',{headers:{'content-type':'application/json'}}):f.read(url)}),/byte limit/);
});
test('manifest rejects traversal even when digest matches',async t=>{
  const f=fixture(t);const {manifest}=createReleaseManifest(f.root,revision);
  manifest.files.push({path:'../secret',bytes:1,sha256:'b'.repeat(64)});
  const bytes=JSON.stringify(manifest);f.write(MANIFEST,bytes);
  await assert.rejects(verifyRelease({base,revision,digest:sha256(bytes),read:f.read}),/Invalid release manifest entry/);
});
test('smoke retries transient stale cache and fails after bounded attempts',async t=>{
  const f=fixture(t);const {digest}=createReleaseManifest(f.root,revision);let calls=0;const waits=[];
  const read=url=>url.pathname.endsWith(MANIFEST)&&++calls===1?new Response('{}',{headers:{'content-type':'application/json'}}):f.read(url);
  assert.equal((await smokeWithRetry({base,revision,digest,read},{wait:async n=>waits.push(n)})).revision,revision);
  assert.deepEqual(waits,[5000]);assert.equal(calls,2);
  let attempts=0;await assert.rejects(smokeWithRetry({base,revision,digest,read:async()=>{attempts++;return new Response('',{status:503})}},{attempts:3,wait:async()=>{}}),/HTTP 503/);assert.equal(attempts,3);
});
test('build rejects oversized data and missing entrypoints before producing manifest',t=>{
  const f=fixture(t);f.write('data/dashboard-overview.json',Buffer.alloc(LIMITS.overview+1));
  assert.throws(()=>createReleaseManifest(f.root,revision),/dashboard-overview.json exceeds budget/);
  assert.equal(fs.existsSync(path.join(f.root,MANIFEST)),false);
  f.write('data/dashboard-overview.json','{}');f.write('asset-manifest.json','{"entrypoints":["missing.js"]}');
  assert.throws(()=>createReleaseManifest(f.root,revision),/Unverified entrypoint/);
});
