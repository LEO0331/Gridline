// Runtime boundary for unknown provider/public JSON. No browser or Node I/O.
// Compact v4 deliberately omits some full-snapshot lineage/retrieval fields.
/** @typedef {Record<string, unknown>} JsonRecord */
/** @typedef {'ok'|'partial'|'degraded'|'unknown'} HealthStatus */
/** @typedef {{recordCount?:number,checkedAt?:string|null,lastSuccessAt?:string|null,tickers?:Record<string,SourceHealth>}} SourceHealthMetadata */
/** @typedef {SourceHealthMetadata & ({status:'ok'|'partial'} | {status:'degraded'|'unknown'})} SourceHealth */
/** @typedef {{source:'prices',type:'close',ticker:string,value:number,observedAt:string,id:string}} PriceObservation */
/** @typedef {{source:'sec',type:string,ticker:string,value:number,observedAt:string,unit:string,periodEnd:string,filedAt:string,id:string}} FinancialObservation */
/** @typedef {{source:'events'|'company-research',type:'infrastructureEvent'|'companyDevelopment',id:string,value:JsonRecord}} EventObservation */
/** @typedef {{source:'eia',type:'rtoDemandActual',value:number,observedAt:string,region:string,unit:string,dataType:'D'}} GridObservation */

/** @param {unknown} value @returns {value is JsonRecord} */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
/** @param {unknown} value @returns {value is string} */
function nonempty(value) { return typeof value === 'string' && value.trim().length > 0; }
/** @param {unknown} value @returns {value is string} */
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
/** @param {unknown} value @returns {value is string} */
function isTimestamp(value) {
  return typeof value === 'string' && isDate(value.slice(0,10)) &&
    (/^\d{4}-\d{2}-\d{2}$/.test(value) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) &&
    Number.isFinite(Date.parse(value));
}
/** @param {unknown} value @returns {value is string} */
function isHttps(value) {
  if (typeof value !== 'string') return false;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
}
/** @param {unknown} value @returns {value is number} */
function finite(value) { return typeof value === 'number' && Number.isFinite(value); }
/** @param {unknown} value @returns {value is number} */
function positive(value) { return finite(value) && value > 0; }
/** @param {JsonRecord} row */
function evidenceUrl(row) { return isRecord(row.provenance) ? row.provenance.originUrl || row.sourceUrl : row.sourceUrl; }
/** @param {unknown} value @returns {value is SourceHealth} */
function isSourceHealth(value) {
  return isRecord(value) && ['ok','partial','degraded','unknown'].includes(String(value.status)) &&
    (value.recordCount === undefined || (finite(value.recordCount) && Number.isSafeInteger(value.recordCount) && value.recordCount >= 0)) &&
    (value.checkedAt == null || isTimestamp(value.checkedAt)) &&
    (value.lastSuccessAt == null || isTimestamp(value.lastSuccessAt)) &&
    (value.tickers === undefined || (isRecord(value.tickers) && Object.values(value.tickers).every(isSourceHealth)));
}
const financialTypes = new Set(['revenue','revenuePrior','dilutedEps','dilutedEpsPrior','capex','currentDebt','longTermDebt']);
/** @param {unknown} row @param {'published'|'ingestion'} [mode] @returns {string|null} */
function observationError(row, mode = 'published') {
  if (!isRecord(row) || !nonempty(row.source) || !nonempty(row.type)) return 'invalid observation discriminator';
  const compactGrid = row.source === 'eia' && row.type === 'rtoDemandActual' && mode === 'published';
  if (!compactGrid && !nonempty(row.id)) return 'missing observation ID';
  if (row.retrievedAt != null && !isTimestamp(row.retrievedAt)) return 'invalid retrieval time';
  if (mode === 'ingestion' && (!isTimestamp(row.observedAt) || !isTimestamp(row.retrievedAt) ||
      Date.parse(row.retrievedAt) < Date.parse(row.observedAt))) return 'invalid ingestion timing';
  if (row.source === 'prices') {
    if (row.type !== 'close' || !nonempty(row.ticker) || !positive(row.value) || !isTimestamp(row.observedAt) ||
        !isHttps(evidenceUrl(row))) return 'invalid price close or evidence';
  } else if (row.source === 'sec') {
    if (!nonempty(row.ticker) || !isTimestamp(row.observedAt) || !isHttps(evidenceUrl(row))) return 'invalid SEC observation or evidence';
    if (row.type === 'filings') {
      if (!Array.isArray(row.value) || !row.value.every(item => isRecord(item) && nonempty(item.form) &&
          nonempty(item.accession) && isDate(item.filed) && isHttps(item.sourceUrl))) return 'invalid SEC filing list';
    } else {
      const duration = ['quarter','annual','year-to-date'].includes(String(row.periodKind));
      if (!financialTypes.has(row.type) || !finite(row.value) || !nonempty(row.unit) ||
          !(row.type.startsWith('dilutedEps') ? /^[A-Z]{3}\/shares$/ : /^[A-Z]{3}$/).test(row.unit) ||
          !isDate(row.periodEnd) || !isDate(row.filedAt) || row.periodEnd > row.filedAt ||
          (row.periodKind === 'instant' ? row.periodStart != null : !duration || !isDate(row.periodStart) || row.periodStart >= row.periodEnd) ||
          !nonempty(row.taxonomy) || !nonempty(row.factTag) ||
          (mode === 'ingestion' && !nonempty(row.accession))) return 'invalid SEC financial fact, unit or period';
    }
  } else if (row.source === 'events' || row.source === 'company-research') {
    const event = row.value;
    if (!isRecord(event) || !nonempty(event.title) || !isHttps(event.url) || !isTimestamp(event.publishedAt) ||
        (row.source === 'events' ? row.type !== 'infrastructureEvent' || !['POWER','GRID','PERMIT','CAPEX'].includes(String(event.category))
          : row.type !== 'companyDevelopment' || !nonempty(row.ticker))) return 'invalid event or company evidence';
    if (mode === 'ingestion' && (!nonempty(event.source) || !nonempty(event.evidenceText))) return 'missing verification evidence';
  } else if (row.source === 'eia') {
    if (row.type !== 'rtoDemandActual' || row.dataType !== 'D' || !nonempty(row.region) ||
        !nonempty(row.unit) || !finite(row.value) || !isTimestamp(row.observedAt) || !isHttps(evidenceUrl(row))) return 'invalid grid demand observation';
  } else if (row.source === 'pjm' || row.source === 'company-ir') {
    if (!isTimestamp(row.observedAt) || !isHttps(evidenceUrl(row)) || row.value == null) return 'invalid optional source observation';
  } else return 'unsupported observation source';
  return null;
}
/** @param {unknown} rows @param {'published'|'ingestion'} [mode] */
function assertObservations(rows, mode = 'published') {
  if (!Array.isArray(rows)) throw new Error('Observations must be an array.');
  const ids = new Set();
  rows.forEach((row, index) => {
    const error = observationError(row, mode);
    if (error) throw new Error('Observation ' + index + ': ' + error);
    if (row.id != null) {
      if (ids.has(row.id)) throw new Error('Duplicate observation ID at index ' + index);
      ids.add(row.id);
    }
  });
}
/** @param {unknown} value @returns {JsonRecord} */
function validateSnapshot(value) {
  if (!isRecord(value) || value.schemaVersion !== 4 || !isTimestamp(value.generatedAt) ||
      !['fresh','partial','stale','unknown'].includes(String(value.freshness)) ||
      !isRecord(value.sourceHealth) || !Object.values(value.sourceHealth).every(isSourceHealth)) throw new Error('Invalid dashboard snapshot envelope.');
  if (value.runtimeProfile !== undefined && value.runtimeProfile !== 'overview-v1') throw new Error('Unsupported runtime snapshot profile.');
  for (const field of ['trackedTickers','benchmarkTickers']) {
    const entries = value[field];
    if (entries !== undefined && (!Array.isArray(entries) || !entries.every(nonempty) || new Set(entries).size !== entries.length)) throw new Error('Invalid snapshot ' + field);
  }
  for (const field of ['outcomes','scores','companyHistory']) {
    const entries = value[field];
    if (entries !== undefined && (!Array.isArray(entries) || !entries.every(isRecord))) throw new Error('Invalid snapshot ' + field);
  }
  for (const field of ['methodologies','backtestCoverage','snapshotChanges','demoReadiness']) {
    if (value[field] != null && !isRecord(value[field])) throw new Error('Invalid snapshot ' + field);
  }
  assertObservations(value.observations);
  return value;
}
/** @param {unknown} value @returns {JsonRecord} */
function validateEventReview(value) {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isTimestamp(value.checkedAt) || !isDate(value.coverageThrough) ||
      !isRecord(value.sourceHealth) || !isRecord(value.sourceHealth.events) || !isSourceHealth(value.sourceHealth.events) ||
      value.sourceHealth.events.checkedAt !== value.checkedAt || !Array.isArray(value.observations) ||
      value.sourceHealth.events.recordCount !== value.observations.length) throw new Error('Invalid event review envelope.');
  assertObservations(value.observations);
  for (const row of value.observations) {
    if (row.source !== 'events' || row.type !== 'infrastructureEvent' ||
        row.value.publishedAt.slice(0,10) > value.coverageThrough ||
        Date.parse(row.value.publishedAt) > Date.parse(value.checkedAt)) throw new Error('Invalid event review scope.');
  }
  return value;
}
module.exports = { isRecord, isDate, isTimestamp, isHttps, positive, isSourceHealth, observationError, assertObservations, validateSnapshot, validateEventReview };
