import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import App from './App';

jest.mock('../Components/AccountGate', () => ({ onPreferences }) => (
  <button type="button" onClick={() => onPreferences({ language: 'en' })}>Apply account language</button>
));

const snapshot = {
  generatedAt: '2026-09-23T00:00:00Z',
  sourceHealth: { prices: { status: 'ok' } },
  observations: Array.from({ length: 10 }, (_, index) => ({
    id: `p${index}`, source: 'prices', type: 'close', ticker: 'NBIS', value: 100 + index,
    observedAt: `2026-09-${String(index + 1).padStart(2, '0')}T00:00:00Z`,
    provenance: { provider: 'Fixture', originUrl: 'https://example.com/prices' },
  })),
};

const dateAt = index => new Date(Date.UTC(2026, 7, 25 + index)).toISOString();
const richSnapshot = {
  generatedAt: dateAt(89),
  sourceHealth: { prices: { status: 'ok' } },
  observations: Array.from({ length: 90 }, (_, index) => ({
    id: `r${index}`, source: 'prices', type: 'close', ticker: 'NBIS', value: 100 + index,
    observedAt: dateAt(index),
    provenance: { provider: 'Fixture', originUrl: 'https://example.com/prices' },
  })),
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.pushState({}, '', '#overview');
});

test('dashboard exposes skip navigation, active route state, and retryable snapshot errors', () => {
  const retry = jest.fn();
  render(<App
    snapshot={{}}
    snapshotState="error"
    onRetrySnapshot={retry}
  />);

  expect(screen.getByRole('link', { name: 'Skip to dashboard content' })).toHaveAttribute('href', '#dashboard-content');
  expect(screen.getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('alert')).toHaveTextContent('Dashboard snapshot could not be loaded');

  fireEvent.click(screen.getByRole('button', { name: 'Retry snapshot' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('tracked company cards expose selection state to assistive technology', () => {
  render(<App snapshot={richSnapshot} />);

  expect(screen.getByRole('button', { name: /Select NBIS/ })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: /Select ORCL/ }));
  expect(screen.getByRole('button', { name: /Select ORCL/ })).toHaveAttribute('aria-pressed', 'true');
});

test('overview switches research lenses without presenting unsourced earnings values', () => {
  render(<App snapshot={snapshot} />);
  expect(screen.getByRole('heading', { level: 2, name: 'Short-term price trend: upward' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Company financials' }));
  expect(screen.getAllByText('Company execution evidence unavailable').length).toBeGreaterThan(0);
  expect(screen.queryByText('86%')).not.toBeInTheDocument();
});

test('technical method selection updates the selected market-signal lens', () => {
  render(<App snapshot={richSnapshot} />);
  expect(screen.getByRole('button', { name: 'Market signals' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Short-term price trend: upward' })).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: /Relative Strength Index/ }));

  expect(screen.getByRole('heading', { level: 2, name: 'RSI above upper reference range' })).toBeInTheDocument();
  expect(screen.getByText('RSI 100.0')).toBeInTheDocument();
  expect(screen.getByText('Momentum · Relative Strength Index')).toBeInTheDocument();
  expect(screen.getByText('No state changes for the selected method in this range.')).toBeInTheDocument();
});

test('overview renders the previous-snapshot change summary', () => {
  const snapshotWithChanges = {
    ...richSnapshot,
    snapshotChanges: {
      available: true,
      from: '2026-11-21T22:00:00.000Z',
      to: richSnapshot.generatedAt,
      summary: { total: 1, price: 1, signal: 0, event: 0, sourceHealth: 0 },
      changes: [{
        id: 'price-nbis',
        type: 'price',
        ticker: 'NBIS',
        before: 188,
        after: 189,
        observedAt: richSnapshot.generatedAt,
        provider: 'Fixture',
        sourceUrl: 'https://example.com/prices',
      }],
    },
  };

  render(<App snapshot={snapshotWithChanges} />);

  expect(screen.getByRole('heading', { level: 3, name: 'Changes since previous snapshot' })).toBeInTheDocument();
  expect(screen.getByText('$188.00 → $189.00')).toBeInTheDocument();
});

test('saved local language is not overwritten when account preferences reload after navigation', () => {
  window.localStorage.setItem('gridline-language', 'zh-TW');
  const onLanguageChange = jest.fn();
  render(<App snapshot={snapshot} language="zh-TW" onLanguageChange={onLanguageChange} />);

  fireEvent.click(screen.getByRole('button', { name: 'Apply account language' }));

  expect(onLanguageChange).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '總覽' })).toBeInTheDocument();
});

test('account language can initialize a browser with no local language preference', () => {
  const onLanguageChange = jest.fn();
  render(<App snapshot={snapshot} language="zh-TW" onLanguageChange={onLanguageChange} />);

  fireEvent.click(screen.getByRole('button', { name: 'Apply account language' }));

  expect(onLanguageChange).toHaveBeenCalledWith('en');
});

test('loaded enabled subset synchronizes the research ticker', () => {
  const { rerender } = render(<App snapshot={{}} snapshotState="loading" />);
  rerender(<App snapshot={{ ...richSnapshot, trackedTickers: ['VRT', 'ETN'] }} />);
  screen.getAllByRole('combobox', { name: 'Company' }).forEach(select => expect(select).toHaveValue('VRT'));
  expect(screen.getByRole('button', { name: /Select VRT/ })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: 'ORCL →' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Business description source ↗' })).toHaveAttribute('href', 'https://www.vertiv.com/');
});

test('company browser defaults to all 20 and filtering preserves the selected research ticker', () => {
  render(<App snapshot={richSnapshot} />);
  const cards = screen.getByRole('region', { name: 'Tracked companies' });
  expect(within(cards).getAllByRole('button')).toHaveLength(20);
  fireEvent.click(screen.getByRole('button', { name: /Select ORCL/ }));
  fireEvent.click(screen.getByRole('button', { name: /AI compute & transition/ }));
  expect(within(cards).getAllByRole('button')).toHaveLength(6);
  screen.getAllByRole('combobox', { name: 'Company' }).forEach(select => expect(select).toHaveValue('ORCL'));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search companies' }), { target: { value: '  applied  ' } });
  expect(within(cards).getAllByRole('button')).toHaveLength(1);
  fireEvent.click(within(cards).getByRole('button', { name: /Select APLD/ }));
  screen.getAllByRole('combobox', { name: 'Company' }).forEach(select => expect(select).toHaveValue('APLD'));
  expect(screen.getAllByText('Short-term trend unavailable').length).toBeGreaterThan(0);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'xyz-no-company' } });
  expect(screen.getByText('No companies match these filters.')).toBeVisible();
  screen.getAllByRole('combobox', { name: 'Company' }).forEach(select => expect(select).toHaveValue('APLD'));
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(within(cards).getAllByRole('button')).toHaveLength(20);
});

test('company browser localizes category, empty state and counts and honors snapshot coverage', () => {
  render(<App snapshot={{ ...richSnapshot, trackedTickers: ['NBIS', 'BE'] }} language="zh-TW" />);
  const cards = screen.getByRole('region', { name: '追蹤公司' });
  expect(within(cards).getAllByRole('button')).toHaveLength(2);
  expect(screen.getByRole('button', { name: /全部 2/ })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: /發電與能源 1/ }));
  expect(within(cards).getByRole('button', { name: /選擇 BE/ })).toBeVisible();
  expect(within(cards).getByText('發電與能源')).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox', { name: '搜尋公司' }), { target: { value: 'NBIS' } });
  expect(screen.getByText('沒有符合篩選條件的公司。')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '重設篩選' }));
  expect(within(cards).getAllByRole('button')).toHaveLength(2);
});

test('theme, category and search intersect without changing the active research company', () => {
  render(<App snapshot={richSnapshot} />);
  const theme = screen.getByRole('combobox', { name: 'Research theme' });
  const search = screen.getByRole('searchbox', { name: 'Search companies' });
  const cards = screen.getByRole('region', { name: 'Tracked companies' });
  expect(theme).toHaveValue('all');
  fireEvent.change(theme, { target: { value: 'hardware' } });
  expect(within(cards).getAllByRole('button')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: /Infrastructure suppliers/ }));
  fireEvent.change(search, { target: { value: 'broadcom' } });
  expect(within(cards).getAllByRole('button')).toHaveLength(1);
  screen.getAllByRole('combobox', { name: 'Company' }).forEach(select => expect(select).toHaveValue('NBIS'));

  fireEvent.click(screen.getByRole('button', { name: 'View matching company cards ↓' }));
  expect(screen.getByRole('heading', { name: 'Latest dated closes' })).toHaveFocus();
  expect(window.location.hash).toBe('#overview');
  fireEvent.click(within(cards).getByRole('button', { name: /Select AVGO/ }));
  screen.getAllByRole('combobox', { name: 'Company' }).forEach(select => expect(select).toHaveValue('AVGO'));

  fireEvent.change(theme, { target: { value: 'neocloud' } });
  expect(screen.getByText('No companies match these filters.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(theme).toHaveValue('all');
  expect(search).toHaveFocus();
  expect(within(cards).getAllByRole('button')).toHaveLength(20);
  screen.getAllByRole('combobox', { name: 'Company' }).forEach(select => expect(select).toHaveValue('AVGO'));
});

test('Traditional Chinese theme labels filter the tracked subset', () => {
  render(<App snapshot={{ ...richSnapshot, trackedTickers: ['NBIS', 'ANET', 'BE'] }} language="zh-TW" />);
  const theme = screen.getByRole('combobox', { name: '研究主題' });
  expect(within(theme).getByRole('option', { name: '電力、冷卻與電網基礎設施' })).toHaveValue('power');
  fireEvent.change(theme, { target: { value: 'power' } });
  const cards = screen.getByRole('region', { name: '追蹤公司' });
  expect(within(cards).getAllByRole('button')).toHaveLength(1);
  expect(within(cards).getByRole('button', { name: /選擇 BE/ })).toBeVisible();
  expect(within(cards).getByText('發電與能源')).toBeVisible();
});

test('Chinese milestone shows a translated headline, translated region and original title', () => {
  const title = 'Loudoun Board Opposes Valley North Transmission Line, Denies Substation Near Dulles Airport';
  const url = 'https://www.loudoun.gov/m/newsflash/Home/Detail/10876';
  const withEvent = { ...snapshot, observations: [...snapshot.observations, {
    id: 'loudoun-event', source: 'events', type: 'infrastructureEvent', retrievedAt: '2026-09-20T00:00:00Z',
    value: { title, url, category: 'PERMIT', region: 'Northern Virginia', source: 'Loudoun', publishedAt: new Date(Date.now() - 86400000).toISOString() },
  }] };
  render(<App snapshot={withEvent} language="zh-TW" />);

  fireEvent.click(screen.getByRole('button', { name: '專案里程碑' }));
  expect(screen.getByRole('heading', { level: 2, name: '勞登郡董事會反對 Valley North 輸電線，否決杜勒斯機場附近的變電站申請' })).toBeInTheDocument();
  expect(screen.getByText(/北維吉尼亞 的許可原始紀錄/)).toBeInTheDocument();
  expect(screen.getByText(`原始標題：${title}`)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '事件' }));
  expect(screen.getByText('最近驗證：2026-09-20')).toBeInTheDocument();
});

test('infrastructure pins preview regional source records and open the matching event list', () => {
  const record = (region, title, daysAgo, category = 'PERMIT') => {
    const publishedAt = new Date(Date.now() - daysAgo * 86400000).toISOString();
    return {
      id: title,
      source: 'events',
      type: 'infrastructureEvent',
      retrievedAt: publishedAt,
      value: {
        title, publishedAt, category, region, source: 'Fixture',
        url: `https://example.com/records/${encodeURIComponent(title)}`,
      },
    };
  };
  const latestVirginiaRecord = record('Northern Virginia', 'County issues a permit', 1);
  const archivedTexasRecord = record('Texas', 'Texas publishes a grid study', 45, 'GRID');
  window.history.pushState({}, '', '#infrastructure');
  render(<App snapshot={{ ...snapshot, observations: [
    ...snapshot.observations,
    record('Northern Virginia', 'County schedules a hearing', 4),
    record('Northern Virginia', 'County publishes draft findings', 3),
    archivedTexasRecord,
    record('Ohio', 'Ohio reports a power milestone', 47, 'POWER'),
    latestVirginiaRecord,
    record('Northern Virginia', 'County publishes final findings', 2),
  ] }} />);

  const virginiaPin = screen.getByRole('button', { name: 'Select Northern Virginia, 4 verified records' });
  const texasPin = screen.getByRole('button', { name: 'Select Texas, 1 verified record' });
  const arizonaPin = screen.getByRole('button', { name: 'Select Arizona, 0 verified records' });
  expect(virginiaPin).toHaveTextContent('4');
  expect(virginiaPin).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(virginiaPin);
  expect(virginiaPin).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('link', { name: /County issues a permit/ })).toHaveAttribute('href', latestVirginiaRecord.value.url);
  expect(screen.getByRole('link', { name: /County publishes final findings/ })).toBeVisible();
  expect(screen.getByRole('link', { name: /County publishes draft findings/ })).toBeVisible();
  expect(screen.queryByRole('link', { name: /County schedules a hearing/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Texas publishes a grid study/ })).not.toBeInTheDocument();

  fireEvent.click(arizonaPin);
  expect(screen.getByText('No verified events for this region.')).toBeVisible();
  expect(virginiaPin).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(texasPin);
  expect(texasPin).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('link', { name: /Texas publishes a grid study/ })).toHaveAttribute('href', archivedTexasRecord.value.url);
  expect(screen.getByText('Archived')).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: /View all regional events/ }));
  expect(new URLSearchParams(window.location.hash.split('?')[1]).get('region')).toBe('Texas');
  expect(screen.getByRole('button', { name: 'Archive (1)' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('heading', { name: 'Texas publishes a grid study' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Ohio reports a power milestone' })).not.toBeInTheDocument();
});

test('Events page exposes configured source scope and excluded candidates', () => {
  window.history.pushState({}, '', '#events');
  const withCoverage = { ...snapshot, sourceHealth: { ...snapshot.sourceHealth, events: {
    status: 'ok', checkedAt: '2026-09-29T01:00:00Z', recordCount: 1,
    coverage: { scope: 'pjm-feed-and-curated-candidates', feedStatus: 'checked', candidateCount: 2, acceptedCount: 1, excludedCount: 1, excluded: [{ title: 'Candidate title', reason: 'record title mismatch' }] },
  } } };
  render(<App snapshot={withCoverage} language="zh-TW" />);
  expect(screen.getByText(/候選 2 筆 · 通過 1 筆 · 排除 1 筆/)).toBeInTheDocument();
  fireEvent.click(screen.getByText('查看排除的候選紀錄（1）'));
  expect(screen.getByRole('listitem')).toHaveTextContent('Candidate title · 頁面標題不相符');
});

test('Events page reports official discovery coverage without claiming every feed succeeded', () => {
  window.history.pushState({}, '', '#events');
  const withCoverage = { ...snapshot, sourceHealth: { events: { status: 'partial', coverage: {
    scope: 'official-discovery-and-curated-candidates', feedStatus: 'partial', candidateCount: 1, acceptedCount: 1, excludedCount: 0,
    sources: { Oracle: { discoveryStatus: 'partial', verificationStatus: 'ok', candidateCount: 1, acceptedCount: 1, excludedCount: 0 } },
  } } } };
  render(<App snapshot={withCoverage} />);
  expect(screen.getByRole('article', { name: 'Oracle' })).toHaveTextContent('DiscoveryPartial');
  expect(screen.getByText('Partial source coverage')).toBeInTheDocument();
  expect(screen.queryByText(/PJM feed and curated candidates checked/)).not.toBeInTheDocument();
});

test('overview keeps partial coverage visible without showing provider errors', () => {
  window.history.pushState({}, '', '#overview');
  const withGap = { ...snapshot, freshness: 'partial', sourceHealth: { events: {
    status: 'partial', coverage: { sources: { Oracle: { discoveryStatus: 'unavailable', discoveryErrors: [{ message: '403 Forbidden' }] } } },
  } } };
  render(<App snapshot={withGap} />);
  expect(screen.getByText(/Partial source coverage/)).toBeVisible();
  expect(screen.queryByText(/403 Forbidden/)).not.toBeInTheDocument();
});
