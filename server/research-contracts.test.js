const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { canonical, stableObservationId, normalizeObservations, attachProvenance } = require('./provenance');
const { assertObservations, validateSnapshot, validateEventReview } = require('../src/researchContracts');
const observedAt = '2026-01-02T00:00:00Z';
const retrievedAt = '2026-01-03T00:00:00Z';
const price = { source:'prices',type:'close',ticker:'NBIS',value:100,observedAt,retrievedAt,sourceUrl:'https://example.com/price',providerName:'Fixture' };
test('recursive canonical identity distinguishes nested filing fields and preserves key permutations', () => {
  for (let i=0;i<128;i++) {
    const first = { source:'sec',type:'filings',ticker:'NBIS',observedAt,value:[{form:'10-Q',filing:{accession:'A'+i, nested:[1,{b:2,a:3}]}}] };
    const permuted = {...first,value:[{filing:{nested:[1,{a:3,b:2}],accession:'A'+i},form:'10-Q'}]};
    assert.equal(stableObservationId(first),stableObservationId(permuted));
    assert.notEqual(stableObservationId(first),stableObservationId({...first,value:[{form:'10-Q',filing:{accession:'B'+i,nested:[1,{b:2,a:3}]}}]}));
  }
  assert.notEqual(canonical(1),canonical('1'));
  assert.notEqual(canonical([1,2]),canonical([2,1]));
  assert.throws(()=>canonical({x:NaN}),/JSON-compatible/);
});
test('exact previous evidence retains old ID; changed source or value cannot reuse it', () => {
  const old = {...attachProvenance(price),id:'obs_legacy'};
  const [same, revised, other] = normalizeObservations('prices',[{...price,retrievedAt:'2026-01-04T00:00:00Z'},{...price,value:101},{...price,providerName:'Other'}],retrievedAt,[old]);
  assert.equal(same.id,old.id);
  assert.deepEqual(same.provenance.lineage,[old.id]);
  assert.equal(same.provenance.identityVersion,1);
  assert.match(revised.id,/^obs_v2_/);
  assert.notEqual(revised.id,other.id);
  assert.equal(normalizeObservations('prices',[price],retrievedAt,[old,{...old,value:999}])[0].id,stableObservationId(price));
});
test('normalized records fail closed on wrong source, invalid numeric values and missing evidence', () => {
  const normalized = attachProvenance(price);
  assert.doesNotThrow(()=>assertObservations([normalized],'ingestion'));
  for (const bad of [{...normalized,value:'100'},{...normalized,value:NaN},{...normalized,value:0},{...normalized,retrievedAt:'bad'},{...normalized,sourceUrl:'javascript:alert(1)',provenance:null}]) assert.throws(()=>assertObservations([bad],'ingestion'));
  assert.throws(()=>assertObservations([normalized,normalized]),/Duplicate observation/);
  assert.throws(()=>normalizeObservations('sec',[price]),/invalid source/);
});
test('all existing committed public artifact schemas are accepted without mutation', () => {
  for (const [filename,validate] of [['dashboard-snapshot.json',validateSnapshot],['dashboard-overview.json',validateSnapshot],['event-review.json',validateEventReview]]) {
    const payload = JSON.parse(fs.readFileSync(path.resolve(__dirname,'../public/data',filename),'utf8'));
    const before = JSON.stringify(payload);
    assert.equal(validate(payload),payload);
    assert.equal(JSON.stringify(payload),before);
  }
});
test('malformed envelopes and mismatched event review cannot be accepted', () => {
  const valid = {schemaVersion:4,generatedAt:retrievedAt,freshness:'partial',sourceHealth:{prices:{status:'ok',recordCount:1}},observations:[attachProvenance(price)]};
  assert.equal(validateSnapshot(valid),valid);
  for (const bad of [{...valid,schemaVersion:99},{...valid,sourceHealth:{prices:{status:'invented'}}},{...valid,observations:null},{...valid,observations:[null]},{...valid,trackedTickers:['NBIS','NBIS']},{...valid,generatedAt:'2026-02-30'}]) assert.throws(()=>validateSnapshot(bad));
  assert.throws(()=>validateEventReview({schemaVersion:1,checkedAt:retrievedAt,coverageThrough:'2026-01-02',sourceHealth:{events:{status:'partial',checkedAt:retrievedAt,recordCount:1}},observations:valid.observations}),/review scope/);
});
