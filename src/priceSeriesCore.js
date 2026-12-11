// Shared daily-close selection for descriptive signals, readiness and V2 simulation.
// Unknown retrieval dates remain retrospective evidence, not proof of availability.
const { isRecord, isTimestamp, isHttps, positive } = require('./researchContracts');
/** @typedef {Record<string, unknown>} JsonRecord */
/** @typedef {{id:string|null,date:string,observedAt:string,value:number,sourceUrl:string|null,provider:string|null,retrievedAt:string|null,raw:JsonRecord}} PriceRow */
/** @param {unknown} value */
function time(value) { return isTimestamp(value) ? Date.parse(value) : -Infinity; }
/** @param {unknown} value */
function text(value) { return typeof value === 'string' && value.length ? value : null; }
/** @param {JsonRecord} row */
function origin(row) {
  const provenance = isRecord(row.provenance) ? row.provenance : {};
  const candidate = provenance.originUrl || row.sourceUrl;
  return isHttps(candidate) ? new URL(candidate).href : null;
}
/** @param {JsonRecord} row */
function provider(row) {
  const provenance = isRecord(row.provenance) ? row.provenance : {};
  return text(provenance.provider || row.providerName);
}
/** @param {PriceRow} row @param {PriceRow} other */
function compareRevision(row, other) {
  const a = time(row.retrievedAt), b = time(other.retrievedAt);
  if (a !== b) return a > b ? 1 : -1;
  const observed = time(row.observedAt) - time(other.observedAt);
  if (observed) return observed;
  const key = (/** @type {PriceRow} */ item) => JSON.stringify([item.id,item.sourceUrl,item.provider,item.value]);
  const first = key(row), second = key(other);
  return first === second ? 0 : first > second ? 1 : -1;
}
/** @param {unknown} observations @param {string} ticker @param {string|null|undefined} [asOf] @param {{requireSource?:boolean,expectedSession?:string|null,acceptDate?:(date:string)=>boolean}} [options] @returns {PriceRow[]} */
function selectDailyPrices(observations, ticker, asOf, options = {}) {
  const cutoff = asOf == null ? Infinity : time(asOf);
  if (cutoff === -Infinity || !Array.isArray(observations)) return [];
  /** @type {Map<string,PriceRow>} */
  const days = new Map();
  for (const raw of observations) {
    if (!isRecord(raw) || raw.source !== 'prices' || raw.type !== 'close' || raw.ticker !== ticker ||
        !positive(raw.value) || !isTimestamp(raw.observedAt)) continue;
    const observed = time(raw.observedAt), retrieved = time(raw.retrievedAt);
    if (observed > cutoff || retrieved > cutoff) continue;
    const date = new Date(observed).toISOString().slice(0,10);
    if ((options.expectedSession && date > options.expectedSession) || (options.acceptDate && !options.acceptDate(date))) continue;
    const sourceUrl = origin(raw);
    if (options.requireSource && !sourceUrl) continue;
    const row = { id:text(raw.id), date, observedAt:raw.observedAt, value:raw.value,
      sourceUrl, provider:provider(raw), retrievedAt:text(raw.retrievedAt), raw };
    const prior = days.get(date);
    if (!prior || compareRevision(row, prior) > 0) days.set(date,row);
  }
  return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
/** @template {{sourceUrl:string|null,provider:string|null}} T @param {T[]} rows @returns {T[]} */
function latestProviderSegment(rows) {
  const latest = rows[rows.length-1];
  if (!latest?.sourceUrl) return [];
  let start = rows.length-1;
  while (start>0 && rows[start-1].sourceUrl===latest.sourceUrl && rows[start-1].provider===latest.provider) start--;
  return rows.slice(start);
}
module.exports = { selectDailyPrices, latestProviderSegment };
