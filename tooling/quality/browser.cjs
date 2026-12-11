const { chromium, expect } = require('@playwright/test');
const { createServer } = require('node:http');
const { readFile, stat } = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../build');
const prefix = '/Gridline/';
const mime = { '.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.txt':'text/plain' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
    let file = path.resolve(root, decodeURIComponent(url.pathname.slice(prefix.length)));
    if (path.relative(root,file).startsWith('..') || path.isAbsolute(path.relative(root,file))) { res.writeHead(403).end(); return; }
    if ((await stat(file)).isDirectory()) file = path.join(file,'index.html');
    res.writeHead(200, {'Content-Type':mime[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-store'}).end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const site = origin + prefix;
  let browser;
  try {
    browser = await chromium.launch({headless:true,chromiumSandbox:true});
    const errors = [];
    async function open(viewport) {
      const context = await browser.newContext({viewport, serviceWorkers:'block', locale:'en-US'});
      await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      return {context,page};
    }
    const {context,page} = await open({width:1440,height:1000});
    await page.goto(site);
    const nav = page.getByRole('navigation',{name:'Primary navigation'});
    await expect(nav).toBeVisible();
    await expect(page.getByRole('heading',{name:/Follow the buildout/})).toBeVisible();
    await expect(page.getByRole('searchbox',{name:'Search companies'})).toBeVisible();
    await expect(page.getByRole('button',{name:/Select NBIS/})).toBeVisible();
    await page.getByRole('searchbox',{name:'Search companies'}).fill('NBIS');
    await expect(page.getByRole('button',{name:/Select NBIS/})).toBeVisible();
    await expect(page.getByRole('button',{name:/Select CRWV/})).toHaveCount(0);
    await page.getByRole('searchbox',{name:'Search companies'}).fill('');
    await nav.getByRole('button',{name:'Events',exact:true}).click();
    await expect(page).toHaveURL(/#events/);
    // Map regions are always offered; other regions depend on the published events.
    // Exercise a stable region without requiring today's snapshot to contain a specific event.
    const regionFilter = page.getByRole('combobox',{name:'Region',exact:true});
    await expect(regionFilter).toBeVisible();
    await expect(regionFilter.getByRole('option',{name:'Northern Virginia',exact:true})).toBeAttached();
    await regionFilter.selectOption({label:'Northern Virginia'});
    await expect(page).toHaveURL(/region=Northern\+Virginia/);
    await page.reload();
    await expect(regionFilter).toHaveValue('Northern Virginia');
    await nav.getByRole('button',{name:'Research Reports',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Research Reports',exact:true})).toBeVisible();
    await expect(page.getByText('Loading the research archive…',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page).toHaveURL(/#reports/);
    await page.getByRole('button',{name:'Switch language'}).click();
    await expect(page.locator('main')).toHaveAttribute('lang','zh-TW');
    await page.reload();
    await expect(page.locator('main')).toHaveAttribute('lang','zh-TW');
    await page.getByRole('button',{name:'切換語言'}).click();
    await expect(page.locator('main')).toHaveAttribute('lang','en');
    await page.goto(site+'#backtest');
    await expect(page.getByRole('combobox',{name:'Backtest version'})).toBeVisible();
    await page.goto(site+'#overview');
    await expect(page.getByRole('heading',{name:/Follow the buildout/})).toBeVisible();
    await expect(page.getByRole('button',{name:/Select NBIS/})).toBeVisible();
    console.log('PASS: production-base navigation, filters, report route, backtest route and persisted language');
    await context.close();

    const fallback = await open({width:1280,height:900});
    let failFull = true;
    await fallback.page.route('**/data/dashboard-overview.json', route => route.fulfill({status:503,body:'unavailable'}));
    await fallback.page.route('**/data/dashboard-snapshot.json', route => failFull ? route.fulfill({status:503,body:'unavailable'}) : route.continue());
    await fallback.page.goto(site);
    await expect(fallback.page.getByRole('alert').filter({hasText:'Dashboard snapshot could not be loaded'})).toBeVisible();
    failFull = false;
    const fullResponse = fallback.page.waitForResponse(response => response.url().endsWith('/dashboard-snapshot.json') && response.ok());
    await fallback.page.getByRole('button',{name:'Retry snapshot'}).click();
    await fullResponse;
    await expect(fallback.page.getByRole('alert').filter({hasText:'Dashboard snapshot could not be loaded'})).toHaveCount(0);
    await expect(fallback.page.getByRole('button',{name:/Select NBIS/})).toBeVisible();
    console.log('PASS: compact snapshot failure, full snapshot fallback and retry');
    await fallback.context.close();

    // Gate selected semantic accessibility requirements while reporting the
    // complete WCAG A/AA scan (including existing contrast/layout findings).
    const blocking = new Set(['button-name','link-name','label','select-name','image-alt','aria-valid-attr','aria-valid-attr-value','aria-required-attr','aria-required-children','aria-required-parent','aria-roles','duplicate-id-aria','aria-hidden-focus','document-title','html-has-lang']);
    // addScriptTag({path}) inserts inline JS, which the production CSP correctly
    // rejects. Serve the locked axe dependency as an external same-origin script
    // via a page-local test route, without changing CSP or the deployed build.
    const axeUrl = site + '__quality__/axe.min.js';
    const axePath = require.resolve('axe-core/axe.min.js');
    for (const viewport of [{width:1440,height:1000},{width:390,height:844}]) {
      const view = await open(viewport);
      await view.page.route(axeUrl, route => route.fulfill({
        status: 200,
        path: axePath,
        contentType: 'application/javascript',
        headers: {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},
      }));
      for (const route of ['overview','events','calendar','reports','health']) {
        await view.page.goto(site+'#'+route);
        // Hash changes alone do not guarantee that lazy routes or their data have rendered.
        // Reload each audited route so axe never scans the previous screen or a Suspense fallback.
        await view.page.reload();
        const headings = {
          overview: /Follow the buildout/,
          events: /Infrastructure developments/,
          calendar: 'Research Catalyst Calendar',
          reports: 'Research Reports',
          health: /Know what is/,
        };
        await expect(view.page.getByRole('heading',{level:1,name:headings[route]})).toBeVisible();
        if (route === 'overview') await expect(view.page.getByRole('button',{name:/Select NBIS/})).toBeVisible();
        if (route === 'events') {
          await expect(view.page.getByRole('combobox',{name:'Region',exact:true})).toBeVisible();
          await expect(view.page.getByText('Loading dashboard snapshot',{exact:true})).toHaveCount(0);
        }
        if (route === 'calendar') await expect(view.page.locator('.head-actions .live')).toContainText('Published ');
        if (route === 'reports') await expect(view.page.getByText('Loading the research archive…',{exact:true})).toHaveCount(0);
        if (route === 'health') await expect(view.page.locator('main.data-health-shell')).toHaveAttribute('aria-busy','false');
        await expect(view.page.getByRole('alert')).toHaveCount(0);
        await view.page.addScriptTag({url:axeUrl});
        assert.equal(await view.page.evaluate(() => typeof window.axe?.run), 'function', 'axe must execute under the unchanged production CSP');
        const violations = await view.page.evaluate(async () => (await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
        console.log('axe',viewport.width,route,JSON.stringify(violations));
        assert.deepEqual(violations.filter(v=>blocking.has(v.id)),[], 'Semantic accessibility violations: '+viewport.width+' '+route);
      }
      await view.context.close();
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: browser journeys and selected WCAG semantic checks');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
