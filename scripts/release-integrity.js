#!/usr/bin/env node
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {gzipSync}=require('node:zlib');
const {setTimeout:sleep}=require('node:timers/promises');
const MiB=1024*1024;
const MANIFEST='release-manifest.json';
const REQUIRED=['index.html','asset-manifest.json','data/dashboard-snapshot.json','data/dashboard-overview.json','data/event-review.json','data/research-reports.json'];
const LIMITS=Object.freeze({totalBuild:40*MiB,verifiedBytes:24*MiB,full:12*MiB,overview:2*MiB,archive:8*MiB+2,review:128*1024,js:3*MiB,jsGzip:1*MiB,chunkGzip:256*1024,cssGzip:128*1024,files:256,manifest:128*1024});
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const revisionPattern=/^[a-f0-9]{40}$/;
const digestPattern=/^[a-f0-9]{64}$/;
const safePath=name=>typeof name==='string'&&/^[A-Za-z0-9_./-]+$/.test(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..');
const types={'.html':['text/html'],'.json':['application/json','text/json'],'.js':['application/javascript','text/javascript'],'.css':['text/css'],'.png':['image/png'],'.ico':['image/x-icon','image/vnd.microsoft.icon'],'.webp':['image/webp'],'.svg':['image/svg+xml'],'.jpg':['image/jpeg'],'.jpeg':['image/jpeg'],'.woff':['font/woff','application/font-woff'],'.woff2':['font/woff2'],'.txt':['text/plain']};
function list(root,dir=root){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const full=path.join(dir,entry.name);
    if(entry.isDirectory())return list(root,full);
    if(!entry.isFile())throw Error('Unsupported release entry: '+entry.name);
    const name=path.relative(root,full).split(path.sep).join('/');
    if(!safePath(name))throw Error('Invalid release path: '+name);
    return [name];
  }).sort();
}
function budget(label,actual,limit){if(actual>limit)throw Error(label+' exceeds budget: '+actual+' > '+limit+' bytes');}
function createReleaseManifest(root,revision){
  if(!revisionPattern.test(revision||''))throw Error('Release requires exact Git revision.');
  const files=list(root).filter(name=>name!==MANIFEST);
  const all=files.map(name=>({name,size:fs.statSync(path.join(root,name)).size}));
  const totalBuild=all.reduce((sum,file)=>sum+file.size,0);
  budget('Total build',totalBuild,LIMITS.totalBuild);
  const served=all.filter(file=>!file.name.endsWith('.map'));
  budget('Verified release',served.reduce((sum,file)=>sum+file.size,0),LIMITS.verifiedBytes);
  if(served.length>LIMITS.files)throw Error('Release file-count budget exceeded.');
  for(const name of REQUIRED)if(!files.includes(name))throw Error('Missing release artifact: '+name);
  for(const [name,limit] of [['data/dashboard-snapshot.json',LIMITS.full],['data/dashboard-overview.json',LIMITS.overview],['data/research-reports.json',LIMITS.archive],['data/event-review.json',LIMITS.review]])budget(name,all.find(file=>file.name===name).size,limit);
  let js=0,jsGzip=0,cssGzip=0;
  const entries=served.map(({name,size})=>{
    const extension=path.extname(name);
    if(!types[extension])throw Error('Unrecognized release media type: '+name);
    const bytes=fs.readFileSync(path.join(root,name));
    if(!size||bytes.length!==size)throw Error('Empty or changed release artifact: '+name);
    if(extension==='.js'){const compressed=gzipSync(bytes).length;js+=size;jsGzip+=compressed;budget(name+' gzip',compressed,LIMITS.chunkGzip);}
    if(extension==='.css')cssGzip+=gzipSync(bytes).length;
    return {path:name,bytes:size,sha256:sha256(bytes)};
  });
  budget('JavaScript raw',js,LIMITS.js);budget('JavaScript gzip',jsGzip,LIMITS.jsGzip);budget('CSS gzip',cssGzip,LIMITS.cssGzip);
  const assets=JSON.parse(fs.readFileSync(path.join(root,'asset-manifest.json'),'utf8'));
  if(!Array.isArray(assets.entrypoints)||!assets.entrypoints.some(name=>name.endsWith('.js')))throw Error('Missing JavaScript entrypoint.');
  for(const name of assets.entrypoints)if(!safePath(name)||!entries.some(entry=>entry.path===name))throw Error('Unverified entrypoint: '+name);
  const manifest={schemaVersion:1,revision,files:entries};
  const encoded=Buffer.from(JSON.stringify(manifest)+'\n');
  budget('Release manifest',encoded.length,LIMITS.manifest);
  fs.writeFileSync(path.join(root,MANIFEST),encoded);
  return {manifest,digest:sha256(encoded),sizes:{totalBuild,js,jsGzip,cssGzip}};
}
function validateManifest(value,revision){
  if(!value||value.schemaVersion!==1||value.revision!==revision||!revisionPattern.test(value.revision)||!Array.isArray(value.files)||value.files.length>LIMITS.files)throw Error('Release manifest revision/schema mismatch.');
  const names=new Set();let bytes=0;
  for(const entry of value.files){
    if(!entry||!safePath(entry.path)||entry.path===MANIFEST||names.has(entry.path)||!types[path.extname(entry.path)]||!Number.isSafeInteger(entry.bytes)||entry.bytes<1||entry.bytes>LIMITS.verifiedBytes||!digestPattern.test(entry.sha256))throw Error('Invalid release manifest entry.');
    names.add(entry.path);bytes+=entry.bytes;
  }
  for(const name of REQUIRED)if(!names.has(name))throw Error('Missing required manifest path: '+name);
  if(!value.files.some(entry=>entry.path.endsWith('.js')))throw Error('Missing release JavaScript.');
  budget('Manifest verified bytes',bytes,LIMITS.verifiedBytes);return value;
}
async function fetchBytes(url,max,media,read){
  const response=await read(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Cache-Control':'no-cache'}});
  if(!response.ok)throw Error('HTTP '+response.status+' for '+url.pathname);
  const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(!media.includes(type))throw Error('Unexpected MIME '+type+' for '+url.pathname);
  if(!response.body)throw Error('Missing release body: '+url.pathname);
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max)throw Error('Response exceeds byte limit: '+url.pathname);chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return Buffer.concat(chunks,size);
}
async function verifyRelease({base,revision,digest,read=fetch,attempt=1}){
  if(!revisionPattern.test(revision||'')||!digestPattern.test(digest||''))throw Error('Missing exact build revision or manifest digest.');
  const root=new URL(base);
  if(root.protocol!=='https:'||root.username||root.password||root.search||root.hash||!root.pathname.endsWith('/'))throw Error('Invalid Pages base URL.');
  const urlFor=name=>{const url=new URL(name==='index.html'?'':name,root);url.searchParams.set('release',revision+'-'+attempt);return url;};
  const manifestBytes=await fetchBytes(urlFor(MANIFEST),LIMITS.manifest,types['.json'],read);
  if(sha256(manifestBytes)!==digest)throw Error('Live release manifest digest mismatch.');
  const manifest=validateManifest(JSON.parse(manifestBytes),revision);
  let cursor=0;const failures=[];
  const worker=async()=>{while(cursor<manifest.files.length&&!failures.length){
    const entry=manifest.files[cursor++];
    try{const bytes=await fetchBytes(urlFor(entry.path),entry.bytes,types[path.extname(entry.path)],read);
      if(bytes.length!==entry.bytes||sha256(bytes)!==entry.sha256)throw Error('Release byte/digest mismatch: '+entry.path);
    }catch(error){failures.push(error);}
  }};
  await Promise.all(Array.from({length:3},worker));
  if(failures.length)throw failures[0];
  return {revision,files:manifest.files.length};
}
async function smokeWithRetry(options,{attempts=5,wait=sleep}={}){
  let error;for(let attempt=1;attempt<=attempts;attempt++){
    try{return await verifyRelease({...options,attempt});}
    catch(failure){error=failure;if(attempt<attempts)await wait(5000*attempt);}
  }throw error;
}
async function main(){
  const [mode,first,second,third]=process.argv.slice(2);
  if(mode==='build'){
    const result=createReleaseManifest(first||'build',second||process.env.GITHUB_SHA);
    if(process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,'manifest_sha256='+result.digest+'\nrevision='+result.manifest.revision+'\n');
    console.log(JSON.stringify({revision:result.manifest.revision,files:result.manifest.files.length,manifestSha256:result.digest,sizes:result.sizes,limits:LIMITS}));
  }else if(mode==='smoke')console.log(JSON.stringify(await smokeWithRetry({base:first,revision:second,digest:third})));
  else throw Error('Usage: release-integrity.js build <directory> <revision> | smoke <base-url> <revision> <manifest-digest>');
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={createReleaseManifest,validateManifest,verifyRelease,smokeWithRetry,LIMITS,REQUIRED,MANIFEST,sha256};
