import { loadDashboardSnapshot, summarizeSnapshot } from './snapshotMeta';
const event = id => ({ id, source: 'events', type: 'infrastructureEvent', value: { title: 'Fixture', url: 'https://example.com/' + id, category: 'PERMIT', publishedAt: '2026-09-22T00:00:00Z' } });
const envelope = { schemaVersion: 4, freshness: 'partial' };

test('snapshot summary uses generatedAt and real provider health', () => {
  const result = summarizeSnapshot({
    generatedAt: '2026-09-17T22:05:00.000Z', freshness: 'partial',
    sourceHealth: { prices: { status: 'ok' }, eia: { status: 'ok' }, sec: { status: 'degraded' } },
    observations: [{ source: 'prices', type: 'close', observedAt: '2026-09-17T00:00:00.000Z' }],
  }, 'en', 'UTC');
  expect(result.generatedLabel).toContain('SEP 17, 2026');
  expect(result.generatedLabel).toContain('UTC');
  expect(result.healthySources).toBe(2);
  expect(result.totalSources).toBe(3);
  expect(result.latestMarketDate).toBe('2026-09-17T00:00:00.000Z');
});

test('snapshot summary excludes inactive research connectors from source totals', () => {
  const result = summarizeSnapshot({
    generatedAt: '2026-09-17T22:05:00.000Z',
    sourceHealth: { prices: { status: 'ok' }, eia: { status: 'ok' }, pjm: { status: 'degraded' }, ferc: { status: 'degraded' }, 'company-ir': { status: 'degraded' } },
  });
  expect(result.healthySources).toBe(2);
  expect(result.totalSources).toBe(2);
});

test('manual event review keeps the market snapshot date and records its own check time', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...envelope, generatedAt: '2026-09-22T23:56:00Z', observations: [], sourceHealth: {} }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ schemaVersion: 1, coverageThrough: '2026-09-22', checkedAt: '2026-09-23T07:45:00Z', sourceHealth: { events: { status: 'partial', checkedAt: '2026-09-23T07:45:00Z', recordCount: 1 } }, observations: [event('event-1')] }) });
  try {
    const result = await loadDashboardSnapshot();
    expect(global.fetch.mock.calls[0][0]).toContain('/data/dashboard-overview.json');
    expect(result.generatedAt).toBe('2026-09-22T23:56:00Z');
    expect(result.sourceHealth.events.checkedAt).toBe('2026-09-23T07:45:00Z');
    expect(result.observations).toHaveLength(1);
  } finally { global.fetch = originalFetch; }
});

test('dashboard loader falls back to the full snapshot when the compact runtime file is unavailable', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...envelope, generatedAt: '2026-09-24T00:04:00Z', observations: [event('fallback')], sourceHealth: {} }) })
    .mockResolvedValueOnce({ ok: false });
  try {
    const result = await loadDashboardSnapshot();
    expect(global.fetch.mock.calls[0][0]).toContain('/data/dashboard-overview.json');
    expect(global.fetch.mock.calls[1][0]).toContain('/data/dashboard-snapshot.json');
    expect(result.observations.map(item => item.id)).toEqual(['fallback']);
  } finally { global.fetch = originalFetch; }
});

test('a newer automated event check supersedes older manual-review records', async () => {
  const originalFetch = global.fetch;
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...envelope, generatedAt: '2026-09-24T00:04:00Z', sourceHealth: { events: { status: 'ok', checkedAt: '2026-09-24T00:04:00Z', recordCount: 1 } }, observations: [event('automated')] }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ schemaVersion: 1, coverageThrough: '2026-09-22', checkedAt: '2026-09-23T08:25:00Z', sourceHealth: { events: { status: 'partial', checkedAt: '2026-09-23T08:25:00Z', recordCount: 1 } }, observations: [event('manual-rejected')] }) });
  try {
    const result = await loadDashboardSnapshot();
    expect(result.sourceHealth.events.status).toBe('ok');
    expect(result.observations.map(item => item.id)).toEqual(['automated']);
  } finally { global.fetch = originalFetch; }
});

test('old last-known-good snapshot is not still shown as live after failed refreshes', () => {
  const summary = summarizeSnapshot({
    generatedAt: '2026-10-01T12:00:00Z',
    freshness: 'fresh',
    observations: [{ source: 'prices', type: 'close', observedAt: '2026-09-30T00:00:00Z' }],
  }, 'en', 'UTC', new Date('2026-10-07T12:00:00Z'));
  expect(summary.retainedSnapshot).toBe(true);
  expect(summary.freshness).toBe('stale');
  expect(summary.latestMarketDate).toBe('2026-09-30T00:00:00Z');
});

test('malformed successful JSON falls back and malformed event review cannot replace health', async () => {
  const originalFetch = global.fetch;
  const valid = { ...envelope, generatedAt: '2026-09-24T00:04:00Z', sourceHealth: {}, observations: [event('valid')] };
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...valid, observations: { bad: true } }) })
    .mockResolvedValueOnce({ ok: true, json: async () => valid })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ schemaVersion: 1, checkedAt: '2026-09-25T00:00:00Z', coverageThrough: '2026-09-24', observations: [], sourceHealth: {} }) });
  try {
    expect(await loadDashboardSnapshot()).toMatchObject(valid);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  } finally { global.fetch = originalFetch; }
});
