const fs = require('fs/promises');
const path = require('path');
const config = require('./config');
const { createService } = require('./service');
const { mergeCompanyHistory } = require('./company-history');
const { mergeSnapshotObservations, mergeSnapshotHealth } = require('./snapshot-merge');
const { buildSnapshotChanges } = require('./snapshot-changes');
const { buildRuntimeSnapshot } = require('./runtime-snapshot');
const { validateSnapshot } = require('../src/researchContracts');
const { replaceArtifacts } = require('./staged-publication');
const { evaluateDemoReadiness, priceRows, MIN_PRICE_ROWS } = require('./demo-readiness');
const { easternParts, isNyseTradingDay, latestExpectedPriceSession } = require('./us-market-calendar');
const {
  reconstructionSummary,
} = require('./historical-reconstruction');
const { scoreCompanies, VERSION: companyScoreVersion } = require('./scoring/engine');
const companies = require('../src/data/companyExposure.json');

const output = path.resolve(__dirname, '..', 'public', 'data', 'dashboard-snapshot.json');
const runtimeOutput = path.resolve(__dirname, '..', 'public', 'data', 'dashboard-overview.json');
const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function publishSnapshots(snapshot, readiness, { fullPath = output, runtimePath = runtimeOutput, io = fs } = {}) {
  if (!readiness.ready) throw new Error(`Public snapshot retained: ${readiness.blockerCount} readiness blockers.`);
  validateSnapshot(snapshot);
  const runtimeSnapshot = validateSnapshot(buildRuntimeSnapshot(snapshot));
  const runtimeJson = `${JSON.stringify(runtimeSnapshot)}\n`;
  await replaceArtifacts([
    { path: fullPath, content: `${JSON.stringify(snapshot, null, 2)}\n` },
    { path: runtimePath, content: runtimeJson },
  ], { io });
  return { runtimeSnapshot, runtimeJson };
}
async function readPrevious() {
  try { return validateSnapshot(JSON.parse(await fs.readFile(output, 'utf8'))); }
  catch (error) {
    if (error.code === 'ENOENT') return { observations: [], sourceHealth: {}, companyHistory: [], scores: [] };
    throw new Error('Existing snapshot is invalid; refusing to replace retained evidence.', { cause: error });
  }
}
async function refreshWithRetry(service, source, attempts = 3, initialTickers = null) {
  let result;
  const tickerOutcomes = new Map();
  const retryableTickers = new Set();
  let retryTickers = initialTickers;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    result = await service.ingest(source, true, retryTickers ? { tickers: retryTickers } : {});
    if (result.tickerOutcomes) {
      for (const item of result.tickerOutcomes) {
        const prior = tickerOutcomes.get(item.ticker);
        tickerOutcomes.set(item.ticker, prior?.status === 'partial' && item.status === 'degraded' && !item.recordCount
          ? { ...prior, latestAttemptError: item.message || item.errors } : item);
        if (item.status !== 'ok' && item.retryable !== false) retryableTickers.add(item.ticker);
        else retryableTickers.delete(item.ticker);
      }
      retryTickers = [...retryableTickers];
      const incomplete = [...tickerOutcomes.values()].filter(item => item.status !== 'ok');
      const successfulCount = [...tickerOutcomes.values()].filter(item => ['ok', 'partial'].includes(item.status)).length;
      result = { ...result, tickerOutcomes: [...tickerOutcomes.values()], status: incomplete.length === 0 ? 'ok' : successfulCount ? 'partial' : 'degraded', recordCount: [...tickerOutcomes.values()].reduce((sum, item) => sum + (item.recordCount || 0), 0) };
      if (!retryTickers.length) return { ...result, attempts: attempt };
    }
    // Event providers already retry transient errors within their own budgets.
    // Do not repeat denied requests just because another provider is partial.
    if (result.status === 'ok' || (source === 'events' && result.coverage)) return { ...result, attempts: attempt };
    if (attempt < attempts) await delay(1000 * (2 ** (attempt - 1)));
  }
  return { ...result, attempts };
}
function priceRefreshTickers(previous, tickers, now = new Date()) {
  const expectedSession = latestExpectedPriceSession(now);
  // Only request incomplete ticker histories. This also supports late recovery
  // across weekends and holidays without refetching already settled symbols.
  return tickers.filter(ticker => {
    const rows = priceRows(previous, ticker).filter(row => row.observedAt.slice(0, 10) <= expectedSession);
    return rows.length < MIN_PRICE_ROWS || rows.at(-1)?.observedAt.slice(0, 10) !== expectedSession;
  });
}
function shouldRefreshPrices(previous, tickers, now = new Date()) {
  return priceRefreshTickers(previous, tickers, now).length > 0;
}
async function main() {
  const previous = await readPrevious(); const service = createService({ ...config, priorSnapshot: previous }); const outcomes = [];
  const now = new Date();
  const trackedTickers = config.tickers || companies.map(company => company.ticker);
  const marketSession = isNyseTradingDay(easternParts(now));
  const benchmarkTickers = config.benchmarkTickers || [];
  const pendingPrices = priceRefreshTickers(previous, [...new Set([...trackedTickers, ...benchmarkTickers])], now);
  for (const source of config.scheduleSources) {
    if (source === 'prices' && !pendingPrices.length) continue;
    outcomes.push(await refreshWithRetry(service, source, 3, source === 'prices' ? pendingPrices : null));
  }
  const fresh = await service.observations();
  const currentHealth = await service.health();
  const successful = new Set(outcomes.filter(item => item.status === 'ok' || item.status === 'partial').map(item => item.source));
  const observations = mergeSnapshotObservations(previous.observations || [], fresh, outcomes);
  const health = mergeSnapshotHealth(previous.sourceHealth || {}, currentHealth, observations);
  const generatedAt = new Date().toISOString();
  const scores = scoreCompanies(companies.filter(company => trackedTickers.includes(company.ticker)), observations, generatedAt);
  const scoreSnapshots = scores.filter(score => score.marketSignal.available).map(score => ({
    ticker: score.ticker,
    asOf: score.asOf,
    marketSignal: score.marketSignal,
    methodologyVersion: score.methodologyVersion,
    lineage: score.lineage || [],
    origin: 'recorded',
    pointInTimeQuality: 'recorded',
  }));

  const companyHistory = mergeCompanyHistory(previous.companyHistory || [], scoreSnapshots, generatedAt);
  const backtestCoverage = reconstructionSummary(companyHistory);

  await service.store.saveScoreSnapshots(scores.filter(score => score.marketSignal.available));

  const snapshot = {
    schemaVersion: 4,
    generatedAt,
    trackedTickers,
    benchmarkTickers,
    freshness: outcomes.every(item => item.status === 'ok') ? 'fresh' : successful.size ? 'partial' : 'stale',
    sourceHealth: health,
    outcomes,
    observations,
    scores,
    methodologies: { companyScore: companyScoreVersion },
    companyHistory,
    backtestCoverage,
    note: 'Static dashboard snapshot. Successful sources replace their prior static data; degraded sources retain last-known-good observations and last-success metadata. Market signals use cited daily closes and the published MA5/MA10 formula. Fundamental, exposure, emotion, confidence, and expectations-gap scores are unavailable pending sourced methodology. No historical scores are reconstructed. Snapshot changes compare only material customer-facing fields against the immediately preceding committed snapshot. Not investment advice.',
  };
  snapshot.snapshotChanges = buildSnapshotChanges(previous, snapshot, { tickers: trackedTickers });
  const readiness = evaluateDemoReadiness(snapshot, { tickers: trackedTickers, now: generatedAt });
  snapshot.demoReadiness = {
    status: readiness.status,
    ready: readiness.ready,
    blockerCount: readiness.blockerCount,
    warningCount: readiness.warningCount,
    priceCoverage: readiness.priceCoverage,
  };
  if (!readiness.ready) {
    const blockers = readiness.checks.filter(item => item.severity === 'blocker' && !item.ok);
    // A runner-local diagnostic is visible to the always() workflow summary,
    // while the previously published JSON files remain untouched.
    if (process.env.SNAPSHOT_REFRESH_REPORT) {
      await fs.writeFile(process.env.SNAPSHOT_REFRESH_REPORT, JSON.stringify({
        checkedAt: generatedAt,
        expectedSession: latestExpectedPriceSession(now),
        blockedTickers: blockers.filter(item => item.id.startsWith('prices-')).map(item => item.id.slice(7)),
        providerFailures: outcomes.find(item => item.source === 'prices')?.tickerOutcomes
          ?.filter(item => item.status !== 'ok')
          .map(item => ({ ticker: item.ticker, providers: item.providerErrors || [] })) || [],
      }));
    }
    console.error(JSON.stringify({ published: false, demoReadiness: snapshot.demoReadiness, blockers, outcomes }, null, 2));
  }
  const { runtimeSnapshot, runtimeJson } = await publishSnapshots(snapshot, readiness);
  console.log(JSON.stringify({
    freshness: snapshot.freshness,
    demoReadiness: snapshot.demoReadiness,
    companyHistoryRecords: companyHistory.length,
    reconstructedRecords: backtestCoverage.reconstructed,
    backtestCoverage,
    methodology: companyScoreVersion,
    runtimeSnapshot: {
      profile: runtimeSnapshot.runtimeProfile,
      observationCount: runtimeSnapshot.observations.length,
      bytes: Buffer.byteLength(runtimeJson),
    },
    snapshotChanges: {
      available: snapshot.snapshotChanges.available,
      from: snapshot.snapshotChanges.from,
      total: snapshot.snapshotChanges.summary.total,
      summary: snapshot.snapshotChanges.summary,
    },
    sources: outcomes.map(item => ({ source: item.source, status: item.status, attempts: item.attempts, recordCount: item.recordCount ?? null, message: item.message, ...(item.coverage ? { coverage: item.coverage } : {}) })),
    marketSession,
  }, null, 2));
}
if (require.main === module) main().catch(error => { console.error(error); process.exit(1); });
module.exports = { refreshWithRetry, shouldRefreshPrices, priceRefreshTickers, publishSnapshots };
