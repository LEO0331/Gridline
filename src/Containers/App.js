import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import AccountGate from '../Components/AccountGate';
import SignalExplainer from '../Components/SignalExplainer';
import PriceChart from '../Components/PriceChart';
import SnapshotChanges from '../Components/SnapshotChanges';
import SnapshotLoadState from '../Components/SnapshotLoadState';
import EventSourceCoverage from '../Components/EventSourceCoverage';
import LoudounPermitTimeline from '../Components/LoudounPermitTimeline';
import ResearchBrief from '../Components/ResearchBrief';
import DailyResearchBrief from '../Components/DailyResearchBrief';
import ResearchCalendar, { UpcomingCatalysts } from '../Components/ResearchCalendar';
import ThematicResearch from '../Components/ThematicResearch';
import CompanyResearch from '../Components/CompanyResearch';
import MarketContext from '../Components/MarketContext';
import { companies, COMPANY_CATEGORIES, categoryLabel as companyCategoryLabel, groupedCompanies, trackedCompanies } from '../companyRegistry';
import { summarizeSnapshot } from '../snapshotMeta';
import { CURRENT_EVENT_DAYS, EVENT_TYPES, infrastructureEvents, eventTitle, REGION_ZH, CATEGORY_ZH } from '../eventModel';
import { formatUsd, marketSignals } from '../marketSignals';
import { SIGNAL_LENSES, signalLens } from '../signalLenses';
import { shouldApplyAccountLanguage } from '../i18n';
import { DEFAULT_SIGNAL_METHOD_ID } from '../signals/registry';
import { filterResearchCompanies, RESEARCH_THEMES } from '../researchThemes';
import { marketContext } from '../marketContext';

const ResearchReports = lazy(() => import('../Components/ResearchReports'));

const REGIONS = [
  { name: 'Northern Virginia', grid: 'PJM', x: 63, y: 31 },
  { name: 'Texas', grid: 'ERCOT', x: 34, y: 64 },
  { name: 'Arizona', grid: 'WECC', x: 19, y: 58 },
  { name: 'Ohio', grid: 'PJM', x: 55, y: 43 },
];
const ALL = 'All regions';
const MAP_REGIONS = REGIONS.map(item => item.name);
const ALL_EVIDENCE = 'All evidence';
const categoryLabel = (type, zh) => zh ? CATEGORY_ZH[type] || type : type;
const regionLabel = (region, zh) => zh ? REGION_ZH[region] || region : region;
const routes = { overview: 'Overview', themes: 'Themes', calendar: 'Calendar', reports: 'Reports', infrastructure: 'Infrastructure', events: 'Events', methodology: 'Methodology' };
const routeLabels = {
  Overview: ['Overview', '總覽'],
  Themes: ['Thematic Research', '主題研究'],
  Calendar: ['Research Calendar', '研究日曆'],
  Reports: ['Research Reports', '研究報告'],
  Infrastructure: ['Infrastructure', '基礎設施'],
  Events: ['Events', '事件'],
  Methodology: ['Methodology', '方法論'],
};
const readRoute = () => {
  const [view, query = ''] = window.location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const region = params.get('region');
  return {
    view: routes[view] || 'Overview',
    calendarQuery: view === 'calendar' ? query : '',
    reportsQuery: view === 'reports' ? query : '',
    requestedTicker: view === 'overview' && companies.some(company => company.ticker === params.get('ticker')) ? params.get('ticker') : null,
    region: view === 'events' || (view === 'infrastructure' && MAP_REGIONS.includes(region)) ? region || ALL : ALL,
    filter: EVENT_TYPES.includes(params.get('filter')) ? params.get('filter') : ALL_EVIDENCE,
    archive: view === 'events' && params.get('archive') === '1',
  };
};
const dateLabel = value => value ? String(value).slice(0, 10) : '—';
const focusOverviewSection = id => document.getElementById(id)?.focus();
const percent = value => Number.isFinite(value) ? `${value >= 0 ? '+' : ''}${value.toFixed(2)}%` : '—';
const trendLabel = (trend, zh) => ({
  above: zh ? '短期價格趨勢向上' : 'Short-term price trend: upward',
  below: zh ? '短期價格趨勢向下' : 'Short-term price trend: downward',
  mixed: zh ? '短期價格趨勢混合' : 'Short-term price trend: mixed',
  unavailable: zh ? '短期趨勢資料不足' : 'Short-term trend unavailable',
})[trend || 'unavailable'];

export default function App({ snapshot = {}, snapshotState = 'ready', onRetrySnapshot = () => {}, language = 'en', onLanguageChange = () => {} }) {
  const [route, setRoute] = useState(readRoute);
  const [themeSelection, setThemeSelection] = useState({ themeId: 'neocloud' });
  const focusedCompanyRoute = useRef(null);
  const companyList = useMemo(() => trackedCompanies(snapshot), [snapshot]);
  const [ticker, setTicker] = useState(() => companyList.find(company => company.ticker === route.requestedTicker)?.ticker || companyList[0]?.ticker || 'NBIS');
  useEffect(() => {
    if (companyList.length && !companyList.some(company => company.ticker === ticker)) setTicker(companyList[0].ticker);
  }, [companyList, ticker]);
  useEffect(() => {
    if (route.requestedTicker && companyList.some(company => company.ticker === route.requestedTicker)) setTicker(route.requestedTicker);
  }, [route, companyList]);
  const [companyCategory, setCompanyCategory] = useState('all');
  const [companyTheme, setCompanyTheme] = useState('all');
  const [companySearch, setCompanySearch] = useState('');
  const [briefRegion, setBriefRegion] = useState(ALL);
  const [lensId, setLensId] = useState('momentum');
  const [signalMethodId, setSignalMethodId] = useState(DEFAULT_SIGNAL_METHOD_ID);
  const zh = language === 'zh-TW';
  const t = (en, tw) => zh ? tw : en;
  const events = useMemo(() => infrastructureEvents(snapshot), [snapshot]);
  const eventRegions = useMemo(() => {
    const regions = events.map(item => item.region).filter(region => typeof region === 'string' && region && region !== ALL);
    return [ALL, ...new Set([...MAP_REGIONS, ...regions].sort())];
  }, [events]);
  const eventRegion = eventRegions.includes(route.region) ? route.region : ALL;
  const hasObservations = Boolean(snapshot.observations?.length);
  useEffect(() => {
    if (route.view === 'Overview' && route.focusCompany !== false && route.requestedTicker === ticker && snapshotState === 'ready'
      && hasObservations && focusedCompanyRoute.current !== route) {
      focusedCompanyRoute.current = route;
      focusOverviewSection('overview-company-research');
    }
  }, [route, ticker, snapshotState, hasObservations]);
  useEffect(() => {
    const heading = { Calendar: 'calendar-title', Themes: 'themes-title' }[route.view];
    if (heading) focusOverviewSection(heading);
  }, [route.view]);
  const currentEvents = events.filter(item => !item.archived);
  const market = useMemo(() => Object.fromEntries(companyList.map(company => [company.ticker, marketSignals(snapshot, company.ticker)])), [snapshot, companyList]);
  const tickers = companyList.map(company => company.ticker);
  const overviewNow = new Date();
  const overviewMarketContext = route.view === 'Overview' && snapshotState === 'ready'
    ? marketContext(snapshot, tickers, overviewNow)
    : null;
  const visibleCompanies = filterResearchCompanies(companyList, { theme: companyTheme, category: companyCategory, search: companySearch });
  const resetCompanyFilters = () => {
    setCompanyTheme('all');
    setCompanyCategory('all');
    setCompanySearch('');
    focusOverviewSection('company-search');
  };
  const companyGroups = groupedCompanies(companyList);
  const selectedCompany = companyList.find(company => company.ticker === ticker);
  const lens = signalLens(snapshot, ticker, lensId, new Date(), signalMethodId);
  const snapshotMeta = summarizeSnapshot(snapshot, language, undefined, overviewNow);
  const snapshotDisplayLabel = snapshotState === 'error'
    ? t('SNAPSHOT UNAVAILABLE', '快照無法取得')
    : snapshotMeta.generatedLabel;
  const eventHealth = snapshot.sourceHealth?.events;
  const easternToday = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/New_York' });
  const yesterday = new Date(`${easternToday}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const priorEasternDate = yesterday.toISOString().slice(0, 10);
  const eventCheckStale = Boolean(eventHealth?.coverageThrough && eventHealth.coverageThrough < priorEasternDate);

  const navigate = (view, options = {}) => {
    const requestedRegion = options.region ?? eventRegion;
    const validRegions = view === 'Events' ? eventRegions : view === 'Infrastructure' ? MAP_REGIONS : [];
    const region = validRegions.includes(requestedRegion) ? requestedRegion : ALL;
    const filter = options.filter || (view === 'Events' ? route.filter : ALL_EVIDENCE);
    const archive = view === 'Events' && (options.archive ?? route.archive);
    const requestedTicker = view === 'Overview' ? options.ticker || null : null;
    const params = new URLSearchParams(view === 'Reports' ? options.query : '');
    if (region !== ALL) params.set('region', region);
    if (filter !== ALL_EVIDENCE) params.set('filter', filter);
    if (archive) params.set('archive', '1');
    if (requestedTicker) params.set('ticker', requestedTicker);
    const query = params.toString();
    window.history.pushState({}, '', `${window.location.pathname}${window.location.search}#${view.toLowerCase()}${query ? `?${query}` : ''}`);
    setRoute({ view, region, filter, archive, requestedTicker, focusCompany: options.focusCompany, calendarQuery: '', reportsQuery: view === 'Reports' ? query : '' });
  };
  const openCompanyResearch = symbol => navigate('Overview', { ticker: symbol });
  const selectOverviewCompany = symbol => {
    if (route.requestedTicker !== symbol) navigate('Overview', { ticker: symbol, focusCompany: false });
  };
  useEffect(() => {
    const sync = () => setRoute(readRoute());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); };
  }, []);

  const eventStatus = !eventHealth ? t('Event feed not checked', '事件來源尚未檢查')
    : eventCheckStale ? t('Event check is stale', '事件檢查已過期')
      : eventHealth.status === 'partial' ? t('Partial source coverage', '部分來源涵蓋')
        : eventHealth.status === 'ok' ? t('Configured event sources checked', '已檢查設定的事件來源')
          : t('Event source check needed', '事件來源需檢查');
  const routeClass = { Overview: 'overview-shell', Calendar: 'calendar-shell', Themes: 'themes-shell', Reports: 'reports-shell' }[route.view];
  return <main className={routeClass ? `shell ${routeClass}` : 'shell'} lang={language}>
    <a className="skip-link" href="#dashboard-content" onClick={event => {
      event.preventDefault();
      focusOverviewSection('dashboard-content');
    }}>{t('Skip to dashboard content', '跳至儀表板內容')}</a>
    <header>
      <button className="brand" onClick={() => navigate('Overview')} aria-label={t('Return to overview', '返回總覽')}><i>◫</i><span><b>GRIDLINE</b><small>{t('INFRASTRUCTURE INTELLIGENCE', '基礎設施情報')}</small></span></button>
      <nav aria-label={t('Primary navigation', '主要導覽')}>
        {Object.values(routes).map(view => <button key={view} onClick={() => navigate(view)}
          className={route.view === view ? 'current' : ''} aria-current={route.view === view ? 'page' : undefined}>
          {t(...routeLabels[view])}
        </button>)}
        <button onClick={() => { window.location.hash = 'health'; window.scrollTo(0, 0); }}>{t('Data status', '資料狀態')}</button>
      </nav>
      <div className="head-actions"><button className="language" aria-label={t('Switch language', '切換語言')} onClick={() => onLanguageChange(zh ? 'en' : 'zh-TW')}>{zh ? 'EN' : '繁中'}</button><span className={`live ${route.view === 'Events' ? eventHealth?.status || 'pending' : snapshotMeta.generatedAt && !snapshotMeta.retainedSnapshot ? 'live' : 'pending'}`}>{route.view === 'Events' ? eventStatus : snapshotMeta.generatedAt ? t(`Published ${dateLabel(snapshotMeta.generatedAt)}`, `已發布快照 ${dateLabel(snapshotMeta.generatedAt)}`) : snapshotState === 'error' ? t('Snapshot unavailable', '快照無法取得') : t('Snapshot loading', '快照載入中')}</span><AccountGate language={language} weight={100} onPreferences={prefs => { if (shouldApplyAccountLanguage(prefs.language)) onLanguageChange(prefs.language); }} /></div>
    </header>
    <div id="dashboard-content" tabIndex="-1">
      {route.view !== 'Calendar' && route.view !== 'Reports' && <SnapshotLoadState
        state={snapshotState}
        hasObservations={hasObservations}
        language={language}
        onRetry={onRetrySnapshot}
      />}

    {route.view === 'Overview' && <>
      <section className="hero overview-intro"><div><p className="eyebrow">{t('DATA-CENTER BUILDOUT RESEARCH', '資料中心建設研究')}</p><h1>{t('Follow the buildout,', '追蹤資料中心建設，')} <em>{t('from grid to market.', '從電網到市場。')}</em></h1><p className="copy">{t('Compare dated grid demand, project decisions, company disclosures and market prices. Inspect each original source and the gaps between them.', '並列具日期的電網需求、專案決策、公司揭露與市場價格，檢視原始來源及證據缺口。')}</p></div><div className="asof"><span>{t('SNAPSHOT PUBLICATION · LOCAL TIME', '快照發布 · 本地時間')}</span><b>{snapshotDisplayLabel}</b><small>{snapshotMeta.totalSources ? t(`${snapshotMeta.healthySources}/${snapshotMeta.totalSources} sources refreshed · ${snapshotMeta.freshness === 'fresh' ? 'current as of publication' : snapshotMeta.freshness === 'partial' ? 'Partial source coverage' : snapshotMeta.publicationFreshness === 'partial' ? 'Last published data retained; refresh delayed · Partial source coverage' : 'Last published data retained; refresh delayed'}`, `${snapshotMeta.healthySources}/${snapshotMeta.totalSources} 個來源已更新 · ${snapshotMeta.freshness === 'fresh' ? '發布時已更新' : snapshotMeta.freshness === 'partial' ? '部分來源涵蓋' : snapshotMeta.publicationFreshness === 'partial' ? '保留上次發布資料；更新延遲 · 部分來源涵蓋' : '保留上次發布資料；更新延遲'}`) : t('Provider status unavailable', '來源狀態未提供')}</small></div></section>
      {snapshotState === 'ready' && <DailyResearchBrief
        snapshot={snapshot}
        ticker={ticker}
        tickers={tickers}
        context={overviewMarketContext}
        now={overviewNow}
        language={language}
        onTickerChange={selectOverviewCompany}
      />}
      <UpcomingCatalysts language={language} now={overviewNow} />
      {snapshotState === 'ready' && route.requestedTicker && !companyList.some(company => company.ticker === route.requestedTicker)
        && <p role="status" className="copy">{t(`${route.requestedTicker} research is unavailable in this snapshot.`, `此快照未提供 ${route.requestedTicker} 研究。`)}</p>}
      {snapshotState === 'ready' && hasObservations && <>
      <section className="company-browser overview-company-filters" aria-labelledby="overview-filters-title">
        <h2 id="overview-filters-title" tabIndex="-1">{t('Explore research themes', '探索研究主題')}</h2>
        <div className="company-theme">
          <label htmlFor="company-theme">{t('Research theme', '研究主題')}</label>
          <select id="company-theme" value={companyTheme} onChange={event => setCompanyTheme(event.target.value)}>
            <option value="all">{t('All Companies', '所有公司')}</option>
            {RESEARCH_THEMES.map(theme => <option key={theme.id} value={theme.id}>{zh ? theme.labelZh : theme.label}</option>)}
          </select>
        </div>
        <div className="company-filters" role="group" aria-label={t('Company categories', '公司類別')}>
          <button onClick={() => setCompanyCategory('all')} aria-pressed={companyCategory === 'all'} className={companyCategory === 'all' ? 'active-filter' : ''}>{t('All', '全部')} <span>{companyList.length}</span></button>
          {COMPANY_CATEGORIES.map(category => <button key={category.id} onClick={() => setCompanyCategory(category.id)} aria-pressed={companyCategory === category.id} className={companyCategory === category.id ? 'active-filter' : ''}>{zh ? category.labelZh : category.label} <span>{companyList.filter(company => company.category === category.id).length}</span></button>)}
        </div>
        <div className="company-search"><label htmlFor="company-search">{t('Search companies', '搜尋公司')}</label><input id="company-search" type="search" value={companySearch} onChange={event => setCompanySearch(event.target.value)} placeholder={t('Ticker or company name', '公司代號或名稱')} /><span role="status">{t('Showing', '顯示')} {visibleCompanies.length} / {companyList.length} {t('companies', '家公司')}</span></div>
        <div className="overview-filter-actions">
          <span>{t('Selected company', '所選公司')} · {ticker}</span>
          {visibleCompanies.length > 0 && <button type="button" className="text overview-jump" onClick={() => focusOverviewSection('overview-company-results')}>{t('View matching company cards ↓', '查看符合條件的公司卡片 ↓')}</button>}
          <a className="text overview-theme-link" href="#themes">{t('Open Thematic Research →', '開啟主題研究 →')}</a>
        </div>
        {!visibleCompanies.length && <p className="company-empty">{t('No companies match these filters.', '沒有符合篩選條件的公司。')} <button onClick={resetCompanyFilters}>{t('Reset filters', '重設篩選')}</button></p>}
      </section>
      <ResearchBrief snapshot={snapshot} ticker={ticker} region={briefRegion} regions={[ALL, ...REGIONS.map(item => item.name)]} language={language} onTickerChange={selectOverviewCompany} onRegionChange={setBriefRegion} />
      <div id="overview-market-context" className="overview-evidence-target" tabIndex="-1">
        <MarketContext snapshot={snapshot} tickers={tickers} context={overviewMarketContext} ticker={ticker} language={language} />
      </div>
      <div id="overview-company-research" className="overview-evidence-target" tabIndex="-1">
        <CompanyResearch snapshot={snapshot} ticker={ticker} language={language} />
      </div>
      <section className="lens-picker" aria-label={t('Select signal lens', '選擇訊號視角')}>
        {SIGNAL_LENSES.map(option => <button key={option.id} onClick={() => setLensId(option.id)} className={lensId === option.id ? 'active-filter' : ''} aria-pressed={lensId === option.id}>{zh ? option.nameZh : option.name}</button>)}
      </section>
      <section className="regime"><div className="regime-name"><div><p className="eyebrow">{t('SELECTED RESEARCH LENS', '所選研究視角')}</p><h2>{zh ? lens.labelZh || lens.label : lens.label}</h2><p>{zh ? lens.methodZh || lens.method : lens.method}</p>{zh && lens.originalTitle && <small>{t('Original title', '原始標題')}：{lens.originalTitle}</small>}<small>{t('Scope', '範圍')}: {zh ? lens.scopeZh || regionLabel(lens.scope, true) : lens.scope} · {t('Source date', '來源日期')}: {dateLabel(lens.observedAt)}</small></div></div><div className="regime-buttons"><select aria-label={t('Company', '公司')} value={ticker} onChange={event => selectOverviewCompany(event.target.value)}>{companyGroups.map(({ category, companies: group }) => <optgroup key={category.id} label={zh ? category.labelZh : category.label}>{group.map(company => <option key={company.ticker} value={company.ticker}>{company.ticker} · {company.name}</option>)}</optgroup>)}</select>{lens.sourceUrl ? <a className="primary" href={lens.sourceUrl} target="_blank" rel="noopener noreferrer">{lens.sourceLabel ? `${zh ? lens.sourceLabelZh || lens.sourceLabel : lens.sourceLabel} ↗` : t('View source ↗', '查看來源 ↗')}</a> : <span>{t('Source unavailable', '來源未提供')}</span>}{lens.additionalSourceUrl && <a className="text" href={lens.additionalSourceUrl} target="_blank" rel="noopener noreferrer">{t('Comparison source ↗', '比較期來源 ↗')}</a>}</div></section>
      <section className="section"><div><p className="eyebrow">{t('VERIFIED EVENT RECORDS', '已驗證事件紀錄')}</p><h3>{t('Verified developments by category', '各類別已驗證進展')}</h3></div><button className="text" onClick={() => navigate('Events')}>{t('View events →', '查看事件 →')}</button></section>
      <section className="drivers">{EVENT_TYPES.map(type => <article key={type}><p className="label">{categoryLabel(type, zh)}</p><strong>{currentEvents.filter(item => item.category === type).length}</strong><small>{t('current verified records', '筆近期已驗證紀錄')}</small></article>)}</section>
      <section className="section company-title"><div><p className="eyebrow">{t('TRACKED MARKET PRICES', '追蹤市場價格')}</p><h2 id="overview-company-results" tabIndex="-1">{t('Latest dated closes', '最近有日期的收盤價')}</h2></div><button type="button" className="text overview-jump" onClick={() => focusOverviewSection('overview-filters-title')}>{t('Company filters ↑', '公司篩選 ↑')}</button></section>
      {visibleCompanies.length === 0 && <p className="copy">{t('Adjust the company filters to see matching cards.', '調整公司篩選條件以查看符合的公司卡片。')}</p>}
      <section className="companies" aria-label={t('Tracked companies', '追蹤公司')}>{visibleCompanies.map(company => { const data = market[company.ticker]; return <button key={company.ticker} className={`company ${ticker === company.ticker ? 'selected-card' : ''}`} onClick={() => selectOverviewCompany(company.ticker)} aria-pressed={ticker === company.ticker} aria-label={t(`Select ${company.ticker} ${company.name}`, `選擇 ${company.ticker} ${company.name}`)}><div className="company-top"><div><b>{company.ticker}</b><small>{company.name}</small></div><span className={data?.changePercent < 0 ? 'negative' : 'positive'}>{percent(data?.changePercent)}</span></div><p className="company-role">{companyCategoryLabel(company, language)}</p><p className="company-description">{zh ? company.descriptionZh || company.description : company.description}</p><strong className="price">{formatUsd(data?.close)}</strong><div className="stat"><span>{t('OBSERVED', '觀察日期')}<b>{dateLabel(data?.observedAt)}</b></span><span>{t('TREND', '趨勢')}<b>{trendLabel(data?.trend, zh)}</b></span></div><div className="gap"><span>{t('SOURCE', '來源')}</span><b>{data?.provider || t('Unavailable', '未提供')}</b></div></button>; })}</section>
      {selectedCompany && <p className="copy company-context">{selectedCompany.ticker} · {zh ? selectedCompany.subcategoryZh : selectedCompany.subcategory} · <a className="text" href={selectedCompany.sourceUrl} target="_blank" rel="noopener noreferrer">{t('Business description source ↗', '業務描述來源 ↗')}</a></p>}
      <PriceChart snapshot={snapshot} ticker={ticker} language={language} methodId={signalMethodId} />
      <div id="overview-snapshot-changes" className="overview-evidence-target" tabIndex="-1">
        <SnapshotChanges snapshot={snapshot} ticker={ticker} language={language} />
      </div>
      <section className="bottom"><SignalExplainer snapshot={snapshot} ticker={ticker} language={language} methodId={signalMethodId} onMethodChange={setSignalMethodId} /><article className="ledger"><div className="panel-title"><div><p className="eyebrow">{t('EVENT LEDGER', '事件帳本')}</p><h3>{t('Recent verified records', '近期已驗證紀錄')}</h3></div></div>{currentEvents.length ? currentEvents.slice(0, 4).map(item => <div className="event" key={item.id}><span className="impact neutral">•</span><div><p><b>{categoryLabel(item.category, zh)}</b> · {dateLabel(item.publishedAt)}</p><h4>{eventTitle(item, language)}</h4><small>{regionLabel(item.region, zh)} · {item.source} · {t('Last verified', '最近驗證')} {dateLabel(item.retrievedAt)}</small></div><a className="quality" href={item.url} target="_blank" rel="noopener noreferrer">{t('RECORD ↗', '紀錄 ↗')}</a></div>) : <p className="event-empty">{t('No verified current events in this snapshot.', '此快照沒有近期已驗證事件。')}</p>}</article></section>
      </>}
    </>}

    {route.view === 'Themes' && <ThematicResearch snapshot={snapshot} snapshotState={snapshotState} language={language}
      now={overviewNow} selection={themeSelection} onSelectionChange={setThemeSelection} onCompanyResearch={openCompanyResearch} />}
    {route.view === 'Calendar' && <ResearchCalendar key={route.calendarQuery} language={language} now={overviewNow}
      query={route.calendarQuery} onCompanyResearch={openCompanyResearch} />}
    {route.view === 'Reports' && <Suspense fallback={<p className="copy" role="status">{t('Loading research reports…', '正在載入研究報告…')}</p>}>
      <ResearchReports language={language} now={overviewNow} onCompanyResearch={openCompanyResearch}
        query={route.reportsQuery} onQueryChange={query => navigate('Reports', { query })} />
    </Suspense>}
    {route.view === 'Infrastructure' && <InfrastructureView region={route.region} events={events} navigate={navigate} zh={zh} />}
    {route.view === 'Events' && <EventsView events={events} health={eventHealth} region={eventRegion} regions={eventRegions} filter={route.filter} archive={route.archive} navigate={navigate} zh={zh} />}
    {route.view === 'Methodology' && <MethodologyView zh={zh} />}
    <footer><span>{t('Dated observations and explicit assumptions · No investment recommendation', '有日期的觀察資料與明示假設 · 非投資建議')}</span><span>{t('Inspect each source and calculation before use.', '使用前請檢視每項來源與計算。')}</span></footer>
    </div>
  </main>;
}

function InfrastructureView({ region, events, navigate, zh }) {
  const t = (en, tw) => zh ? tw : en;
  const selected = REGIONS.find(item => item.name === region);
  const records = events.filter(item => region === ALL || item.region === region);
  const recent = records.filter(item => !item.archived);
  const preview = (recent.length ? recent : records).slice(0, 3);

  return <section className="view-page">
    <p className="eyebrow">{t('INFRASTRUCTURE / VERIFIED REGIONAL RECORDS', '基礎設施 / 已驗證區域紀錄')}</p>
    <h1>{t('Regional developments', '各區域進展，')}<br/><em>{t('with original records.', '附上原始紀錄。')}</em></h1>
    <p className="copy">{t('Select a map pin to see verified events for that region.', '選擇地圖標記以查看該區域的已驗證事件。')}</p>
    <div className="infrastructure-grid">
      <article className="map-panel">
        <div className="panel-title">
          <div><p className="eyebrow">{t('REGION NAVIGATION', '區域導覽')}</p><h3>{t('Tracked locations', '追蹤地點')}</h3></div>
          <button className="text reset-regions" aria-controls="regional-records" aria-pressed={region === ALL} onClick={() => navigate('Infrastructure', { region: ALL })}>{t('All regions', '所有區域')}</button>
        </div>
        <div className="usa-map">
          {REGIONS.map(item => {
            const label = regionLabel(item.name, zh);
            const count = events.filter(event => event.region === item.name).length;
            return <button
              key={item.name}
              aria-label={t(`Select ${label}, ${count} verified ${count === 1 ? 'record' : 'records'}`, `選擇 ${label}，${count} 筆已驗證紀錄`)}
              aria-controls="regional-records"
              aria-pressed={region === item.name}
              onClick={() => navigate('Infrastructure', { region: item.name })}
              className={`map-dot ${region === item.name ? 'active-dot' : ''}`}
              style={{ left: `${item.x}%`, top: `${item.y}%` }}
            >
              <i aria-hidden="true" />
              <span className="map-dot-label">{label} <b>{count}</b></span>
            </button>;
          })}
        </div>
      </article>
      <article className="region-detail" id="regional-records" aria-labelledby="regional-records-title">
        <p className="eyebrow">{t('SELECTED REGION', '所選區域')}</p>
        <h2 id="regional-records-title">{selected ? regionLabel(selected.name, zh) : t('All regions', '所有區域')} <em>/ {selected?.grid || 'US'}</em></h2>
        <div aria-live="polite">
          <div className="metric-stack">
            <div><span>{t('CURRENT RECORDS', '近期紀錄')}</span><b>{recent.length}</b></div>
            <div><span>{t('ARCHIVED RECORDS', '封存紀錄')}</span><b>{records.length - recent.length}</b></div>
          </div>
          {preview.length ? <ul className="regional-events">
            {preview.map(item => <li key={item.url}>
              <div className="regional-event-meta">
                <time dateTime={item.publishedAt}>{dateLabel(item.publishedAt)}</time>
                <span>{categoryLabel(item.category, zh)}</span>
                {item.archived && <span className="regional-event-archive">{t('Archived', '已封存')}</span>}
              </div>
              <a href={item.url} target="_blank" rel="noopener noreferrer">{eventTitle(item, zh ? 'zh-TW' : 'en')}</a>
            </li>)}
          </ul> : <p className="regional-events-empty">{selected ? t('No verified events for this region.', '此區域目前沒有已驗證事件。') : t('No verified events available.', '目前沒有已驗證事件。')}</p>}
        </div>
        <button className="primary" onClick={() => navigate('Events', { region, filter: ALL_EVIDENCE, archive: records.length > 0 && recent.length === 0 })}>
          {selected ? t('View all regional events', '查看此區域的所有事件') : t('View all events', '查看所有事件')} <span aria-hidden="true">→</span>
        </button>
      </article>
    </div>
  </section>;
}

const EVENT_SUMMARY_ZH = {
  'https://www.loudoun.gov/m/newsflash/home/detail/10874': '郡議會同意日後審議一項決議案；若獲通過，部分資料中心與變電站申請的最終決議可能暫緩最多一年。',
  'https://www.loudoun.gov/m/newsflash/Home/Detail/10876': '郡議會表達反對擬議輸電線路，並否決杜勒斯機場附近變電站的土地使用申請。',
  'https://www.loudoun.gov/m/newsflash/home/detail/10993': '勞登郡表示，董事會於 11 月 17 日表決，將部分資料中心與變電站申請的審議暫停最多 12 個月。',
  'https://www.oracle.com/news/announcement/oracle-statement-2026-11-20/': 'Oracle 表示，Abilene 資料中心園區接近完工，Shackelford 園區已取得所需許可。',
  'https://www.oracle.com/news/announcement/blog/project-jupiter-proposes-increase-to-the-community-benefits-package-agreement-2026-12-01/': 'Oracle 表示，新墨西哥州 Project Jupiter 整座園區的供電仍須取得州與地方政府核准。擬議的額外電費抵減及其他社區補助，取決於計畫能否回到原訂交付時程。',
  'https://gov.texas.gov/news/post/governor-abbott-directs-twdb-to-penalize-data-center-reporting-failures': '德州州長要求水資源發展委員會對資料中心等用水大戶執行用水申報規定。逾期未提交調查表可能影響部分用水許可的申請資格。',
  'https://gov.texas.gov/news/post/governor-abbott-directs-comprehensive-data-center-audit': '德州州長要求州內電網主管機構，先完成對申請接入 ERCOT 電網的資料中心稽核，計畫方可繼續推進。',
  'https://gov.texas.gov/news/post/east-texas-data-center-withdraws-after-falling-short-of-governor-abbotts-standards': '德州州長辦公室表示，Diode 已撤回在亨德森郡 Cedar Creek Lake 附近興建資料中心的計畫。',
  'https://investor.oracle.com/investor-news/news-details/2026/Oracle-Announces-Q1-Results-Driven-by-Triple-Digit-Growth-in-Cloud-Infrastructure-Revenues/default.aspx': 'Oracle 公布季度業績，內容包括資本支出及新增資料中心容量交付。',
};

function EventsView({ events, health, region, regions, filter, archive, navigate, zh }) {
  const t = (en, tw) => zh ? tw : en;
  const matching = events.filter(item => (region === ALL || item.region === region) && (filter === ALL_EVIDENCE || item.category === filter));
  const recent = matching.filter(item => !item.archived);
  const archived = matching.filter(item => item.archived);
  const list = archive ? archived : recent;
  const regionSelect = useRef(null);
  const archiveButton = useRef(null);
  const showArchive = () => navigate('Events', { archive: true });
  const status = !health ? t('No source check recorded', '尚無來源檢查紀錄')
    : health.status === 'ok' ? t('Configured sources checked', '已檢查設定來源')
      : health.status === 'partial' ? t('Limited source review', '部分來源已檢查')
        : t('Source refresh needs attention', '來源更新需檢查');
  return <section className="view-page">
    <p className="eyebrow">{t('EVENTS / VERIFIED SOURCE RECORDS', '事件 / 已驗證來源紀錄')}</p>
    <h1>{t('Infrastructure developments', '基礎設施進展')}<br/><em>{t('with original sources.', '附上原始來源。')}</em></h1>
    <p className="copy">{t(`Recent shows records published within ${CURRENT_EVENT_DAYS} days. Older validated records appear in Archive while retained in the snapshot.`, `近期顯示最近 ${CURRENT_EVENT_DAYS} 天發布的紀錄；較舊且仍保留於快照中的已驗證紀錄可在封存查看。`)}</p>
    <p className="copy">{status}{health?.checkedAt ? ` · ${dateLabel(health.checkedAt)}` : ''}{health?.coverageThrough ? t(` · curated sources through ${health.coverageThrough}`, ` · 人工維護來源涵蓋至 ${health.coverageThrough}`) : ''}{health?.recordCount !== undefined ? t(` · ${health.recordCount} verified in this check`, ` · 本次確認 ${health.recordCount} 筆`) : ''}{zh ? '。' : '.'}</p>
    <p className="copy">{t('Older records remain visible with their own last-verification dates.', '較早的紀錄仍可查看；每筆均標示最近一次驗證日期。')}</p>
    {health?.coverage && <section className="event-coverage" aria-label={t('Event source coverage', '事件來源涵蓋範圍')}>
      <b>{t('SOURCE COVERAGE', '來源涵蓋範圍')}</b>
      <p>{health.coverage.sources ? t('Official discovery and curated candidate checks are reported below.', '下方列出官方新事件探索與人工候選紀錄的檢查狀態。') : health.coverage.feedStatus === 'unavailable' ? t('PJM feed unavailable; curated candidates were checked.', 'PJM 動態來源無法取得；已檢查人工候選紀錄。') : t('PJM feed and curated candidates checked.', '已檢查 PJM 動態來源與人工候選紀錄。')} {t(`${health.coverage.candidateCount} candidates · ${health.coverage.acceptedCount} accepted · ${health.coverage.excludedCount} excluded${health.coverage.duplicateCount ? ` · ${health.coverage.duplicateCount} duplicate` : ''}. This is the configured source scope, not all U.S. infrastructure events.`, `候選 ${health.coverage.candidateCount} 筆 · 通過 ${health.coverage.acceptedCount} 筆 · 排除 ${health.coverage.excludedCount} 筆${health.coverage.duplicateCount ? ` · 去重 ${health.coverage.duplicateCount} 筆` : ''}。此為設定來源的涵蓋範圍，並非全美所有基礎設施事件。`)}</p>
      <EventSourceCoverage coverage={health.coverage} language={zh ? 'zh-TW' : 'en'} />
      {health.coverage.excludedCount > 0 && <details><summary>{t(`Review excluded candidates (${health.coverage.excludedCount})`, `查看排除的候選紀錄（${health.coverage.excludedCount}）`)}</summary><ul>{(health.coverage.excluded || []).map((item, index) => <li key={`${item.title}-${index}`}><strong>{item.title || t('Untitled candidate', '未命名候選紀錄')}</strong> · {zh ? exclusionReasonZh(item.reason) : item.reason}{item.url && <a href={item.url} target="_blank" rel="noopener noreferrer"> · {t('Unverified link ↗', '未驗證連結 ↗')}</a>}</li>)}</ul>{health.coverage.excludedOmittedCount > 0 && <p>{t(`${health.coverage.excludedOmittedCount} additional excluded candidates are not listed here.`, `另有 ${health.coverage.excludedOmittedCount} 筆排除的候選紀錄未列於此。`)}</p>}</details>}
    </section>}
    {zh && <p className="copy">中文標題供快速閱讀；原始標題及連結保留供核對。</p>}
    <div className="event-toolbar">
      <div className="event-region-filter">
        <label>
          {t('Region', '區域')}
          <select ref={regionSelect} value={region} onChange={event => navigate('Events', { region: event.target.value })}>
            {regions.map(name => <option key={name} value={name}>{regionLabel(name, zh)}</option>)}
          </select>
        </label>
        {region !== ALL && <button className="text" onClick={() => {
          navigate('Events', { region: ALL });
          regionSelect.current?.focus();
        }}>{t('Clear region', '清除區域篩選')}</button>}
      </div>
      <div role="group" aria-label={t('Event publication period', '事件發布期間')}>
        <button onClick={() => navigate('Events', { archive: false })} className={!archive ? 'active-filter' : ''} aria-pressed={!archive}>{t('Recent', '近期')} ({recent.length})</button>
        <button ref={archiveButton} onClick={showArchive} className={archive ? 'active-filter' : ''} aria-pressed={archive}>{t('Archive', '封存')} ({archived.length})</button>
      </div>
      <div role="group" aria-label={t('Event categories', '事件類別')}>
        <button onClick={() => navigate('Events', { filter: ALL_EVIDENCE })} className={filter === ALL_EVIDENCE ? 'active-filter' : ''} aria-pressed={filter === ALL_EVIDENCE}>{t('All categories', '所有類別')}</button>
        {EVENT_TYPES.map(type => <button key={type} onClick={() => navigate('Events', { filter: type })} className={filter === type ? 'active-filter' : ''} aria-pressed={filter === type}>{categoryLabel(type, zh)}</button>)}
      </div>
    </div>
    {health?.status === 'degraded' && <p className="event-source-warning">{t('The latest refresh was incomplete. Previously verified records remain visible.', '最新來源更新未完成；先前已驗證紀錄仍可查看。')}</p>}
    <LoudounPermitTimeline events={events} region={region} filter={filter} zh={zh} />
    <div className="event-table">{list.length ? list.map(item => <article key={item.id}>
      <span className="impact neutral">•</span>
      <div><p className="eyebrow">{categoryLabel(item.category, zh)} · {dateLabel(item.publishedAt)} · {regionLabel(item.region, zh)}</p><h3>{eventTitle(item, zh ? 'zh-TW' : 'en')}</h3>{zh && <small className="source-language">原始標題：{item.title}</small>}{(zh ? EVENT_SUMMARY_ZH[item.url] : item.summary) && <p>{zh ? EVENT_SUMMARY_ZH[item.url] : item.summary}</p>}</div>
      <div className="event-meta"><b>{t('ORIGINAL SOURCE', '原始資料來源')}</b><span>{item.source}</span><span>{t('Last verified', '最近驗證')}：{dateLabel(item.retrievedAt)}</span><a className="text" href={item.url} target="_blank" rel="noopener noreferrer">{t('Open record ↗', '開啟原始紀錄 ↗')}</a></div>
    </article>) : !archive && archived.length ? <div className="event-empty">
      <p>{t('No recent records match these filters.', '目前沒有符合這些篩選條件的近期紀錄。')}</p>
      <button className="text" onClick={() => {
        showArchive();
        archiveButton.current?.focus();
      }}>{t('View archived records', '查看封存紀錄')}</button>
    </div> : <p className="event-empty">{t('No verified records match this view.', '目前沒有符合條件的已驗證紀錄。')}</p>}</div>
  </section>;
}

function exclusionReasonZh(reason = '') {
  if (reason.startsWith('record inaccessible')) return '來源頁面無法存取';
  return ({ 'invalid metadata or non-primary URL': '資料欄位或原始網址不符合規則', 'record title mismatch': '頁面標題不相符', 'supporting text missing': '頁面缺少支持內容', 'publication date missing': '頁面缺少發布日期' })[reason] || '未通過來源驗證';
}

function MethodologyView({ zh }) {
  const t = (en, tw) => zh ? tw : en;
  return <section className="view-page methodology"><p className="eyebrow">{t('METHOD / NICHE RESEARCH LENSES', '方法 / 專題研究視角')}</p><h1>{t('Follow the buildout', '追蹤建設週期，')}<br/><em>{t('without market noise.', '減少市場雜訊。')}</em></h1><div className="method-grid"><article><span>01</span><h3>{t('Market signals', '市場訊號')}</h3><p>{t('Compare sourced closing-price history through trend, momentum and volatility methods. Each method describes a different aspect of past price behavior and remains separate from investment recommendations.', '以趨勢、動能與波動度方法比較具來源的收盤價歷史。各方法描述過去價格行為的不同面向，並與投資建議明確區隔。')}</p></article><article><span>02</span><h3>{t('Company financials', '公司財務')}</h3><p>{t('Use period-aware SEC revenue and diluted EPS facts with filing date and exact source link. A disclosure is shown without a growth verdict until comparable periods exist.', '使用標明報告期間、申報日期及原始連結的 SEC 營收與稀釋每股盈餘（EPS）資料。若無可比較期間，只顯示揭露，不判定成長。')}</p></article><article><span>03</span><h3>{t('Grid demand', '電網需求')}</h3><p>{t('Compares properly typed PJM actual-demand observations across comparable days. Regional demand does not isolate data centers or confirm power secured for a project.', '以明確標示類型的 PJM 實際需求資料比較可比日期。區域用電量無法單獨辨識資料中心需求，也不能證明個別專案已取得供電。')}</p></article><article><span>04</span><h3>{t('Project milestones', '專案里程碑')}</h3><p>{t('Specific permit, grid, or company records require an accessible primary page, publication date, matching title and supporting passage. We do not infer a numeric price impact.', '許可、電網或公司紀錄需有可存取的一級來源頁面、發布日期、相符標題及支持段落；不推測對股價的數值影響。')}</p></article></div><div className="method-note">{t('These lenses are separate evidence views, not a combined buy/sell score. Valuation percentiles, regional MW and fundamental ratings stay unavailable until sourced methods exist.', '這些是獨立的證據視角，不是合成的買賣分數。估值百分位、區域 MW 及基本面評級在有來源方法前均不顯示。')}</div></section>;
}
