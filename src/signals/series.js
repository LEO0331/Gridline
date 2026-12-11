import { selectDailyPrices, latestProviderSegment } from '../priceSeriesCore';

export function normalizePriceObservations(observations = [], ticker, cutoff) {
  return selectDailyPrices(observations, ticker, cutoff).map(({raw, retrievedAt, ...row}) => row);
}

export function latestSourceSegment(rows = []) {
  return latestProviderSegment(rows);
}

export function evidenceFor(rows = [], minimumObservations = 0) {
  const segment = latestSourceSegment(rows);
  const window = minimumObservations > 0 ? segment.slice(-minimumObservations) : segment;
  const latest = segment[segment.length - 1] || null;
  return {
    observationCount: segment.length,
    windowObservationCount: window.length,
    sourceUrl: latest?.sourceUrl || null,
    provider: latest?.provider || null,
    observationIds: window.map(row => row.id).filter(Boolean),
  };
}
