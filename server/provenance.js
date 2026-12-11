const crypto = require('crypto');

const PROVIDERS = {
  sec: { name: 'U.S. Securities and Exchange Commission', url: 'https://www.sec.gov/edgar/search/', dataClass: 'primary' },
  eia: { name: 'U.S. Energy Information Administration', url: 'https://www.eia.gov/opendata/', dataClass: 'primary' },
  pjm: { name: 'PJM Interconnection', url: 'https://www.pjm.com/', dataClass: 'primary' },
  ferc: { name: 'Federal Energy Regulatory Commission', url: 'https://data.ferc.gov/', dataClass: 'primary' },
  'company-ir': { name: 'Company investor relations', url: null, dataClass: 'primary' },
  prices: { name: 'Stooq market data', url: 'https://stooq.com/', dataClass: 'market' },
  events: { name: 'Verified infrastructure event sources', url: null, dataClass: 'primary' },
  'company-research': { name: 'Verified official company disclosures', url: null, dataClass: 'primary' },
};

// Canonical JSON recursively preserves nested keys, array order and primitive types.
// Reject non-JSON values rather than silently hashing a lossy representation.
function canonical(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + Array.from(value, canonical).join(',') + ']';
  if (value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    return '{' + Object.keys(value).sort().filter(key => value[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  throw new Error('Observation identity requires JSON-compatible evidence.');
}

// Identity excludes retrieval and normalization metadata, but includes economically
// meaningful dimensions that v1 omitted (e.g. currency, fact definition, provider).
function observationIdentity(item) {
  return canonical([
    item.source, item.type, item.ticker ?? null, item.region ?? null,
    item.periodStart ?? null, item.periodEnd ?? null, item.observedAt,
    item.unit ?? null, item.currency ?? null, item.periodKind ?? null,
    item.filedAt ?? null, item.accession ?? null, item.taxonomy ?? null,
    item.factTag ?? null, item.dataType ?? null, item.fuel ?? null,
    item.providerName ?? item.provenance?.provider ?? PROVIDERS[item.source]?.name ?? item.source,
    sourceUrlFor(item, PROVIDERS[item.source] || { url: null }),
    item.value,
  ]);
}

function stableObservationId(item) {
  return 'obs_v2_' + crypto.createHash('sha256').update(observationIdentity(item)).digest('hex').slice(0, 32);
}

// Only reuse IDs whose full semantic identity matches a known previous record.
// Do not guess a legacy identity from its lossy hash. Ambiguous old IDs are
// excluded, and distinct evidence can never overwrite a reused legacy ID.
function identityIndex(previous = []) {
  const byId = new Map(), byKey = new Map();
  for (const row of previous) {
    if (!row || typeof row.id !== 'string') continue;
    let key; try { key = observationIdentity(row); } catch { continue; }
    if (!byId.has(row.id)) byId.set(row.id, new Set());
    byId.get(row.id).add(key);
    if (!byKey.has(key)) byKey.set(key, new Set());
    byKey.get(key).add(row.id);
  }
  return new Map([...byKey].flatMap(([key, ids]) => {
    const safe = [...ids].filter(id => byId.get(id).size === 1).sort((a, b) =>
      Number(a.startsWith('obs_v2_')) - Number(b.startsWith('obs_v2_')) || a.localeCompare(b));
    return safe.length ? [[key, safe[0]]] : [];
  }));
}

function sourceUrlFor(item, provider) {
  if (item.sourceUrl) return item.sourceUrl;
  if (item.provenance?.originUrl) return item.provenance.originUrl;
  if (item.value && typeof item.value === 'object' && item.value.url) return item.value.url;
  return provider.url;
}

function attachProvenance(item, defaults = {}) {
  const source = item.source || defaults.source;
  if (!source) throw new Error('Observation provenance requires a source.');
  const retrievedAt = item.retrievedAt || defaults.retrievedAt || new Date().toISOString();
  const observedAt = item.observedAt || item.periodEnd || defaults.observedAt || retrievedAt;
  const provider = PROVIDERS[source] || { name: source, url: null, dataClass: 'external' };
  const normalized = { ...item, source, observedAt, retrievedAt };
  const id = defaults.identityIndex?.get(observationIdentity(normalized)) || stableObservationId(normalized);
  const originUrl = sourceUrlFor(normalized, provider);
  return {
    ...normalized,
    id,
    observationId: id,
    provenance: {
      observationId: id,
      source,
      provider: normalized.providerName || provider.name,
      dataClass: normalized.providerDataClass || provider.dataClass,
      originUrl,
      observedAt,
      retrievedAt,
      confidence: normalized.confidence === null || normalized.confidence === undefined ? null : Number.isFinite(Number(normalized.confidence)) ? Number(normalized.confidence) : null,
      lineage: [id],
      transformation: 'normalized-observation-v1',
      identityVersion: id.startsWith('obs_v2_') ? 2 : 1,
    },
  };
}

function normalizeObservations(source, observations, retrievedAt = new Date().toISOString(), previous = []) {
  if (!Array.isArray(observations)) throw new Error('Provider observations must be an array.');
  const index = identityIndex(previous);
  return observations.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || (item.source && item.source !== source)) throw new Error('Provider observation has an invalid source or shape.');
    return attachProvenance(item, { source, retrievedAt, identityIndex: index });
  });
}

function provenanceSummary(observations) {
  const rows = observations || [];
  const sources = [...new Set(rows.map(item => item.source).filter(Boolean))].sort();
  const withOrigin = rows.filter(item => item.provenance?.originUrl).length;
  const primary = rows.filter(item => item.provenance?.dataClass === 'primary').length;
  return {
    observationCount: rows.length,
    sources,
    primarySourceRatio: rows.length ? primary / rows.length : 0,
    originUrlCoverage: rows.length ? withOrigin / rows.length : 0,
  };
}

module.exports = { PROVIDERS, canonical, observationIdentity, identityIndex, stableObservationId, attachProvenance, normalizeObservations, provenanceSummary };
