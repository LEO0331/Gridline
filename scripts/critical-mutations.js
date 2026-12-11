#!/usr/bin/env node
// Deliberate, bounded, single-edit mutants in an isolated temporary copy.
// Baseline must pass, and the selected regression must fail with testCodeFailure.
// A missing anchor, syntax failure, timeout, or unrelated infrastructure error is
// not credited as a killed mutant. No live providers or working-tree writes.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const mutants=[
  {name:'future retrieval cutoff',file:'src/priceSeriesCore.js',from:'if (observed > cutoff || retrieved > cutoff) continue;',to:'if (observed > cutoff) continue;',test:'server/price-series-contracts.test.js',pattern:'generated daily revisions match independent reference'},
  {name:'provider continuity',file:'src/priceSeriesCore.js',from:' && rows[start-1].provider===latest.provider',to:'',test:'server/price-series-contracts.test.js',pattern:'MA5/MA10 matches independent arithmetic'},
  {name:'nested identity',file:'server/provenance.js',from:".map(key => JSON.stringify(key) + ':' + canonical(value[key]))",to:".map(key => JSON.stringify(key) + ':null')",test:'server/research-contracts.test.js',pattern:'recursive canonical identity distinguishes nested filing fields'},
  {name:'snapshot schema',file:'src/researchContracts.js',from:'value.schemaVersion !== 4',to:'false',test:'server/research-contracts.test.js',pattern:'malformed envelopes and mismatched event review'},
  {name:'snapshot rollback',file:'server/staged-publication.js',from:'if (!entry.installed) continue;',to:'if (entry.installed) continue;',test:'server/staged-publication.test.js',pattern:'second rename failure restores preceding artifact bytes'},
  {name:'live manifest digest',file:'scripts/release-integrity.js',from:'if(sha256(manifestBytes)!==digest)',to:'if(false)',test:'scripts/release-integrity.test.js',pattern:'stale manifest, stale data, wrong MIME and excess body fail closed'},
];
function runTests(dir,mutant){
  const result=spawnSync(process.execPath,['--test','--test-name-pattern',mutant.pattern,mutant.test],{cwd:dir,encoding:'utf8',timeout:30000,maxBuffer:2*1024*1024});
  if(result.error||result.signal||result.status===null)throw Error('Mutation test infrastructure failure: '+mutant.name+' '+(result.error||result.signal));
  return {status:result.status,output:result.stdout+'\n'+result.stderr};
}
function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gridline-mutants-'));
  try{
    for(const folder of ['src','server','scripts'])fs.cpSync(path.join(root,folder),path.join(dir,folder),{recursive:true});
    let killed=0;
    for(const mutant of mutants){
      const file=path.join(dir,mutant.file),original=fs.readFileSync(file,'utf8');
      if(original.split(mutant.from).length!==2)throw Error('Mutation anchor must occur exactly once: '+mutant.name);
      const baseline=runTests(dir,mutant);
      if(baseline.status!==0||!baseline.output.split('\n').some(line=>line.startsWith('ok ')&&line.includes(mutant.pattern)))throw Error('Mutation baseline failed: '+mutant.name+'\n'+baseline.output);
      try{
        fs.writeFileSync(file,original.replace(mutant.from,mutant.to));
        const mutated=runTests(dir,mutant);
        if(mutated.status!==1||!mutated.output.split('\n').some(line=>line.startsWith('not ok ')&&line.includes(mutant.pattern))||!mutated.output.includes('testCodeFailure'))throw Error('Mutant survived or regression did not fail as expected: '+mutant.name+'\n'+mutated.output);
        killed++;console.log('KILLED: '+mutant.name);
      }finally{fs.writeFileSync(file,original);}
    }
    console.log('Critical mutation gate: '+killed+'/'+mutants.length+' killed.');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
if(require.main===module){try{main();}catch(error){console.error(error.message);process.exitCode=1;}}
