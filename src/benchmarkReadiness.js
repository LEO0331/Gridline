const { easternParts, isNyseTradingDay, latestExpectedPriceSession } = require('./us-market-calendar');
const { selectDailyPrices, latestProviderSegment } = require('./priceSeriesCore');

const BENCHMARK_TICKERS = ['SPY', 'QQQ'];
const MIN_BENCHMARK_ROWS = 61;
const timestamp = value => Number.isFinite(Date.parse(value || '')) ? Date.parse(value) : null;
// Coverage validation is shared by snapshot acceptance and Data Health. Benchmarks
// remain optional: their gaps cannot make the company research universe unavailable.
function benchmarkReadiness(snapshot = {}, now = new Date()) {
  const reference = now instanceof Date ? now.getTime() : timestamp(now);
  const generated = timestamp(snapshot.generatedAt);
  const cutoff = reference === null || !Number.isFinite(reference) ? null : Math.min(reference, generated ?? reference);
  const expectedSession = cutoff === null ? null : latestExpectedPriceSession(new Date(reference));
  return BENCHMARK_TICKERS.map(ticker => {
    const rows = cutoff === null ? [] : selectDailyPrices(snapshot.observations,ticker,new Date(cutoff).toISOString(),{
      requireSource:true, expectedSession,
      acceptDate: date => isNyseTradingDay(easternParts(new Date(`${date}T17:00:00Z`))),
    });
    const latest = rows[rows.length - 1] || null;
    const continuousRows = latest?.provider ? latestProviderSegment(rows) : [];
    const current = Boolean(latest && latest.date === expectedSession);
    const reasons = [];
    if (!latest) reasons.push('missing');
    else {
      if (!current) reasons.push('stale');
      if (!latest.provider) reasons.push('provider');
      if (continuousRows.length < MIN_BENCHMARK_ROWS) reasons.push('history');
      if (continuousRows.length < rows.length) reasons.push('continuity');
    }
    const ready = current && continuousRows.length >= MIN_BENCHMARK_ROWS;
    return { ticker, count: rows.length, continuousCount: continuousRows.length,
      firstAt: continuousRows[0]?.observedAt || null, lastAt: latest?.observedAt || null,
      retrievedAt: latest?.retrievedAt || null, provider: latest?.provider || null, sourceUrl: latest?.sourceUrl || null,
      expectedSession, current, ready, available20: current && continuousRows.length >= 21,
      available60: ready, reasons };
  });
}

module.exports = { BENCHMARK_TICKERS, MIN_BENCHMARK_ROWS, benchmarkReadiness };
