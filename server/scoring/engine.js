const { VERSION, METHODOLOGY } = require('./methodology-v2');
const { selectDailyPrices, latestProviderSegment } = require('../../src/priceSeriesCore');
const { isTimestamp } = require('../../src/researchContracts');

const round = value => Math.round(value * 10000) / 10000;

function priceRows(observations, ticker, asOf) {
  if (!isTimestamp(asOf)) throw new Error('asOf must be a valid ISO date');
  return selectDailyPrices(observations,ticker,asOf).map(row=>row.raw);
}

function averagePrice(rows) {
  return round(rows.reduce((sum, row) => sum + Number(row.value), 0) / rows.length);
}

function marketSignal(observations, ticker, asOf) {
  if (!isTimestamp(asOf)) throw new Error('asOf must be a valid ISO date');
  const rows = selectDailyPrices(observations, ticker, asOf);
  if (rows.length < METHODOLOGY.longWindow) {
    return {
      available: false, reason: 'insufficient-price-history', trend: null,
      ma5: null, ma10: null, spreadPct: null,
      observationCount: rows.length, observedAt: rows.at(-1)?.observedAt || null,
      sourceUrl: null, lineage: [],
    };
  }
  const used = rows.slice(-METHODOLOGY.longWindow);
  if (latestProviderSegment(rows).length < METHODOLOGY.longWindow) {
    return {
      available: false, reason: 'missing-or-mixed-price-reference', trend: null,
      ma5: null, ma10: null, spreadPct: null,
      observationCount: rows.length, observedAt: used.at(-1).observedAt,
      sourceUrl: null, lineage: [],
    };
  }
  const ma5 = averagePrice(used.slice(-METHODOLOGY.shortWindow));
  const ma10 = averagePrice(used);
  const close = Number(used.at(-1).value);
  return {
    available: true,
    reason: null,
    trend: close > ma5 && ma5 > ma10 ? 'above' : close < ma5 && ma5 < ma10 ? 'below' : 'mixed',
    ma5,
    ma10,
    spreadPct: round((ma5 / ma10 - 1) * 100),
    observationCount: rows.length,
    observedAt: used.at(-1).observedAt,
    sourceUrl: used.at(-1).sourceUrl,
    lineage: used.map(row => row.id).filter(Boolean),
  };
}

function scoreCompany(company, observations = [], asOf = new Date().toISOString()) {
  const signal = marketSignal(observations, company.ticker, asOf);
  return {
    ticker: company.ticker,
    name: company.name,
    methodologyVersion: VERSION,
    asOf,
    calculatedAt: new Date().toISOString(),
    fundamentals: null,
    emotion: null,
    exposure: null,
    gap: null,
    confidence: null,
    marketSignal: signal,
    scores: { marketSignal: signal },
    lineage: signal.lineage,
    provenance: {
      methodologyVersion: VERSION,
      sourceUrl: signal.sourceUrl,
      lineage: signal.lineage,
      pointInTimeCutoff: asOf,
      formula: METHODOLOGY.formula,
    },
  };
}

function scoreCompanies(companies, observations = [], asOf = new Date().toISOString()) {
  return (companies || []).map(company => scoreCompany(company, observations, asOf));
}

module.exports = { scoreCompany, scoreCompanies, marketSignal, priceRows, VERSION };
