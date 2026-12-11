const test = require('node:test');
const assert = require('node:assert/strict');
const { selectDailyPrices, latestProviderSegment } = require('../src/priceSeriesCore');
const { marketSignal } = require('./scoring/engine');
const { priceRows, runBacktestV2 } = require('../src/backtestV2');
const { validateHistory } = require('./price-history');
const { observationError } = require('../src/researchContracts');
const day = i => new Date(Date.UTC(2026,0,i+1)).toISOString();
const row = (i,value,extra={})=>({id:'p'+i,source:'prices',type:'close',ticker:'NBIS',value,observedAt:day(i),retrievedAt:day(i),sourceUrl:'https://example.com/price',providerName:'Fixture',...extra});
function reference(input, cutoff) {
  const eligible=input.filter(r=>r.source==='prices'&&r.type==='close'&&r.ticker==='NBIS'&&typeof r.value==='number'&&Number.isFinite(r.value)&&r.value>0&&r.observedAt<=cutoff&&(!r.retrievedAt||r.retrievedAt<=cutoff));
  const dates=[...new Set(eligible.map(r=>r.observedAt))].sort();
  return dates.map(date=>eligible.filter(r=>r.observedAt===date).sort((a,b)=>(b.retrievedAt||'').localeCompare(a.retrievedAt||''))[0].id);
}
test('generated daily revisions match independent reference and remain permutation invariant',()=>{
  for(let seed=0;seed<64;seed++){
    const input=Array.from({length:24},(_,i)=>row(i,100+(i*17+seed)%37));
    for(let i=0;i<24;i++) if((i+seed)%3===0) input.push(row(i,200+i,{id:'revision-'+i,retrievedAt:day(i+2)}));
    input.push(row(3,-1,{id:'invalid'}),row(4,100,{id:'other',ticker:'OTHER'}),row(5,1,{id:'future',retrievedAt:day(40)}));
    const cutoff=day(10+seed%14);
    const actual=selectDailyPrices(input,'NBIS',cutoff);
    assert.deepEqual(actual.map(r=>r.id),reference(input,cutoff));
    assert.deepEqual(selectDailyPrices([...input].reverse(),'NBIS',cutoff),actual);
    assert.deepEqual(priceRows(input,'NBIS',cutoff).map(r=>r.id),actual.map(r=>r.id));
    assert.equal(new Set(actual.map(r=>r.date)).size,actual.length);
    assert.ok(actual.every(r=>r.observedAt<=cutoff&&r.retrievedAt<=cutoff));
  }
});
test('MA5/MA10 matches independent arithmetic and excludes future revisions or mixed references',()=>{
  for(let seed=0;seed<64;seed++){
    const rows=Array.from({length:10},(_,i)=>row(i,10+(seed+i*7)%101));
    const signal=marketSignal([...rows,row(9,999,{id:'future',retrievedAt:day(12)})],'NBIS',day(10));
    const mean=n=>Math.round(rows.slice(-n).reduce((a,b)=>a+b.value,0)/n*10000)/10000;
    assert.equal(signal.available,true);
    assert.equal(signal.ma5,mean(5));assert.equal(signal.ma10,mean(10));
    assert.equal(signal.lineage.includes('future'),false);
    const mixed=rows.map((r,i)=>i===4?{...r,providerName:'Other'}:r);
    assert.equal(latestProviderSegment(selectDailyPrices(mixed,'NBIS',day(10))).length,5);
    assert.equal(marketSignal(mixed,'NBIS',day(10)).available,false);
  }
});
test('equal retrieval timestamps have deterministic selection and unknown dates remain disclosed',()=>{
  const input=[row(0,100,{id:'a',retrievedAt:null}),row(0,101,{id:'b',retrievedAt:null})];
  assert.deepEqual(selectDailyPrices(input,'NBIS',day(3)),selectDailyPrices(input.reverse(),'NBIS',day(3)));
  assert.equal(runBacktestV2({ticker:'NBIS',asOf:day(3)},input).coverage.unknownRetrievalDates,1);
  assert.equal(selectDailyPrices(input,'NBIS','invalid').length,0);
});
test('generated trade sequences never overlap and higher costs cannot improve fixed-trade returns',()=>{
  for(let seed=0;seed<48;seed++){
    const input=Array.from({length:90},(_,i)=>row(i,100+((i*7+seed*11)%23)));
    const settings={ticker:'NBIS',holdingSessions:1+seed%9,asOf:day(91),slippageBps:5};
    const zero=runBacktestV2({...settings,transactionCostBps:0},input);
    const costly=runBacktestV2({...settings,transactionCostBps:100},input);
    assert.deepEqual(zero.trades.map(t=>[t.signalAt,t.entryAt,t.exitAt]),costly.trades.map(t=>[t.signalAt,t.entryAt,t.exitAt]));
    let end='';
    for(const t of costly.trades){assert.ok(t.signalAt<t.entryAt&&t.entryAt<t.exitAt&&end<t.entryAt);end=t.exitAt;}
    assert.ok(costly.metrics.portfolioReturn<=zero.metrics.portfolioReturn+1e-12);
  }
});
test('duplicate and malformed market history cannot manufacture minimum coverage',()=>{
  const options={now:new Date('2026-01-03T00:00:00Z'),minRows:2};
  const close={date:'2026-01-02',close:100};
  assert.throws(()=>validateHistory([close,close,{date:'2026-02-30',close:1}], 'NBIS',options),/returned 1 usable/);
  assert.throws(()=>validateHistory([close,{...close,close:101}], 'NBIS',options),/conflicting closes/);
});
test('financial contract rejects malformed reporting periods and incompatible EPS units',()=>{
  const fact={id:'f',source:'sec',type:'dilutedEps',ticker:'NBIS',value:-0.4,unit:'USD/shares',periodStart:'2025-01-01',periodEnd:'2025-12-31',periodKind:'annual',filedAt:'2026-01-02',observedAt:day(1),retrievedAt:day(2),accession:'a',taxonomy:'us-gaap',factTag:'EarningsPerShareDiluted',sourceUrl:'https://example.com/filing'};
  assert.equal(observationError(fact,'ingestion'),null);
  for(const variant of [{unit:'USD'},{periodStart:'2025-02-30'},{periodEnd:'2026-02-01'},{value:'-0.4'},{accession:null},{periodKind:'instant'}]) assert.notEqual(observationError({...fact,...variant},'ingestion'),null);
});
