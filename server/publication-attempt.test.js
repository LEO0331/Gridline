const test=require('node:test');
const assert=require('node:assert/strict');
const {createPublicationAttempt}=require('./publication-attempt');
test('publication state machine rejects commit before validation and enforces terminal phases',()=>{
  const attempt=createPublicationAttempt();
  assert.throws(()=>attempt.advance('committed'),/Illegal publication transition/);
  assert.throws(()=>attempt.assertPhase('ready'),/requires ready/);
  for(const phase of ['collected','validated','archived','ready','committed','published'])attempt.advance(phase);
  assert.equal(attempt.state,'published');
  assert.throws(()=>attempt.advance('retry'),/Illegal publication transition/);
});
test('publication conflict and failure require a new attempt, not a reused candidate',()=>{
  for(const terminal of ['retry','unchanged','failed']){
    const attempt=createPublicationAttempt();
    for(const phase of ['collected','validated','archived','ready',terminal])attempt.advance(phase);
    assert.throws(()=>attempt.advance('collected'),/Illegal publication transition/);
    assert.equal(createPublicationAttempt().state,'baseline');
  }
});
