const test=require('node:test');
const assert=require('node:assert/strict');
const {createRefreshQueue}=require('./refresh-queue');
const {createSchedulerTick}=require('./scheduler');
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
test('bounded refresh queue serializes distinct tasks and rejects excess work',async()=>{
  const queue=createRefreshQueue({maxPending:2});const gate=deferred();const calls=[];
  const first=queue.run(async()=>{calls.push('first');await gate.promise;throw Error('provider failed')});
  const rejected=assert.rejects(first,/provider failed/);
  const second=queue.run(()=>{calls.push('second');return 2});
  const third=queue.run(()=>{calls.push('third');return 3});
  await assert.rejects(queue.run(()=>{throw Error('must not execute')}),/queue is full/);
  assert.deepEqual(queue.status(),{active:1,pending:2,maxPending:2});
  gate.resolve();await rejected;assert.deepEqual(await Promise.all([second,third]),[2,3]);
  assert.deepEqual(calls,['first','second','third']);
});
test('scheduler is single-flight across date boundaries and handles rejected providers',async()=>{
  let now=new Date('2026-12-09T22:00:00Z');const gate=deferred();const calls=[];const logs=[];
  const service={ingest:async source=>{calls.push(source);if(calls.length===1){await gate.promise;throw Error('provider unavailable')}return {source,status:'ok'}}};
  const tick=createSchedulerTick(service,{scheduleSources:['sec','prices','sec']},{log:x=>logs.push(x)},()=>now);
  const first=tick();now=new Date('2026-12-10T22:00:00Z');assert.equal(await tick(),false);
  gate.resolve();assert.equal(await first,true);assert.equal(await tick(),true);assert.equal(await tick(),false);
  assert.deepEqual(calls,['sec','prices','sec','prices']);
  assert.match(logs.join('\n'),/provider unavailable/);
});
