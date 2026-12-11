const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// YAML is already supplied by the existing React build toolchain.
const YAML = require('yaml');
const { easternParts, latestExpectedPriceSession } = require('../server/us-market-calendar');
const load = name => YAML.parse(fs.readFileSync(path.join(__dirname, '..', '.github', name), 'utf8'));

test('calendar discovery uses read-only credentials and dispatches Pages only after a verified push', () => {
  const workflow = load('workflows/research-calendar-sync.yml');
  assert.deepEqual(workflow.on.workflow_dispatch.inputs.mode.options, ['dry-run', 'review', 'verified']);
  assert.equal(workflow.on.schedule[0].cron, '17 3 * * 2');
  assert.equal(workflow.permissions.contents, 'read');
  assert.equal(workflow.jobs.discover.permissions, undefined);
  assert.match(workflow.jobs.review.if, /inputs.mode != 'dry-run'/);
  assert.match(workflow.jobs.publish.if, /inputs.mode == 'verified'/);
  const dispatch = workflow.jobs.publish.steps.find(step => step.run?.includes('gh workflow run deploy-pages.yml'));
  assert.equal(dispatch.if, "steps.publish-calendar.outputs.changed == 'true'");
  assert.match(dispatch.run, /-f reason=application/);
  assert.match(dispatch.run, /Pages dispatch failed/);
});

test('calendar baseline recovery dispatches fresh read-only discovery only for typed conflicts', () => {
  const workflow = load('workflows/research-calendar-sync.yml');
  assert.equal(workflow.on.workflow_dispatch.inputs.baseline_retry.default, 0);
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  const scan = workflow.jobs.discover.steps.find(step => step.id === 'scan');
  assert.match(scan.run, /0\|1\|2/);
  assert.match(scan.env.BASELINE_RETRY, /inputs.baseline_retry/);
  assert.equal(workflow.jobs.discover.steps[0].with['persist-credentials'], false);
  const publish = workflow.jobs.publish;
  assert.equal(publish.permissions.actions, 'write');
  const retry = publish.steps.find(step => step.run?.includes('gh workflow run research-calendar-sync.yml'));
  assert.match(retry.if, /failure\(\)/);
  assert.match(retry.if, /steps\.publish-calendar\.outcome == 'failure'/);
  assert.match(retry.if, /steps\.publish-calendar\.outputs\.baseline_conflict == 'true'/);
  assert.match(retry.run, /--ref main -f mode=verified/);
  assert.ok(retry.run.includes('-f past_days="${PAST_DAYS:-30}"'));
  assert.ok(retry.run.includes('-f future_days="${FUTURE_DAYS:-90}"'));
  assert.ok(retry.run.includes('-f baseline_retry="$next"'));
  assert.match(retry.run, /0\|1\)/);
  assert.match(retry.run, /2\).*recovery exhausted/);
  assert.match(retry.run, /RUN_ATTEMPT.*!= 1/);
  assert.match(retry.run, /This run remains failed/);
  assert.match(retry.run, /Fresh discovery dispatch failed/);
});

test('pull requests and deployments use the same regression gate', () => {
  for (const [name, job] of [['pr-ci.yml', 'verify'], ['deploy-pages.yml', 'build']]) {
    const steps = load(`workflows/${name}`).jobs[job].steps;
    const gate = steps.findIndex(step => step.uses === './.github/actions/verify');
    const build = steps.findIndex(step => step.run === 'npm run build');
    assert.ok(gate >= 0 && build > gate);
    assert.ok(steps.some(step => step.run === 'npm run demo:check'));
  }
  assert.equal(load('workflows/deploy-pages.yml').jobs.deploy.needs, 'build');
  const shared = load('actions/verify/action.yml').runs.steps.map(step => step.run);
  assert.ok(shared.includes('npm run test:workflows'));
  assert.ok(shared.includes('npm run test:unit'));
  assert.ok(shared.includes('npm run test:api'));
});

test('production verification runs for manual snapshots as well as main pushes', () => {
  const workflow = load('workflows/deploy-pages.yml');
  assert.deepEqual(workflow.on.push.branches, ['main']);
  assert.ok(workflow.jobs.build.if.includes("github.ref == 'refs/heads/main'"));
  assert.ok(!workflow.jobs.build.if.includes('inputs.reason'));
  assert.ok(!workflow.jobs.build.if.includes('lighthouse'));
  assert.ok(workflow.on.push['paths-ignore'].includes('docs/**'));
});

test('weekly Lighthouse skips publication and snapshot audits do not skip verification', () => {
  const workflow = load('workflows/deploy-pages.yml');
  assert.ok(workflow.on.schedule.length);
  assert.ok(workflow.jobs.build.if.includes("github.event_name != 'schedule'"));
  assert.ok(workflow.jobs.lighthouse.if.includes("github.event_name == 'schedule'"));
  assert.ok(workflow.jobs.lighthouse.if.includes("needs.deploy.result == 'success'"));
  assert.ok(workflow.jobs.lighthouse.if.includes('always()'));
  assert.equal(workflow.concurrency['cancel-in-progress'], false);
  const changes = workflow.jobs.plan.steps.find(step => step.id === 'changes');
  assert.ok(changes.run.includes('research-reports'));
});

test('data refresh avoids frontend installs and uses safe bounded publishing', () => {
  const workflow = load('workflows/daily-snapshot.yml');
  const steps = workflow.jobs.refresh.steps;
  assert.ok(!steps.some(step => /npm ci/.test(step.run || '')));
  const publisher = steps.find(step => step.id === 'publish-snapshot');
  assert.ok(publisher.run.includes('node scripts/publish-snapshot.js'));
  assert.ok(publisher.env.SEC_USER_AGENT);
  assert.ok(publisher.env.SNAPSHOT_REFRESH_REPORT);
  assert.ok(publisher.if.includes('price-retry.outputs.needed'));
  assert.ok(publisher.env.SCHEDULE_SOURCES.includes("'prices'"));
  const preflight = steps.find(step => step.id === 'price-retry');
  assert.ok(preflight.run.includes('scripts/price-retry-plan.js'));
  assert.ok(preflight.if.includes('github.event.schedule'));
  const summary = steps.find(step => step.run?.includes('workflow-summary.js'));
  assert.equal(summary.if, "always() && steps.publish-snapshot.outcome != 'skipped'");
  assert.ok(summary.env.REFRESH_OUTCOME.includes('publish-snapshot.outcome'));
  assert.ok(summary.env.SNAPSHOT_REFRESH_REPORT);
  assert.ok(summary.env.RETRY_STAGE.includes("'final'"));
  const dispatch = steps.find(step => step.run?.includes('gh workflow run'));
  assert.ok(dispatch.if.includes("steps.publish-snapshot.outputs.changed == 'true'"));
  assert.ok(dispatch.run.includes('-f reason=snapshot'));
});

test('daily snapshot runs the next US morning after price feeds have settled', () => {
  const workflow = load('workflows/daily-snapshot.yml');
  assert.deepEqual(workflow.on.schedule.map(item => item.cron), ['17 12 * * *', '17 15 * * *', '17 18 * * *']);
  for (const [runAt, expectedHour, expectedSession] of [
    ['2026-10-14T12:17:00Z', '08', '2026-10-13'], // EDT
    ['2026-11-04T12:17:00Z', '07', '2026-11-03'], // EST
    ['2026-10-19T12:17:00Z', '08', '2026-10-16'], // Monday after weekend
  ]) {
    const at = new Date(runAt);
    assert.equal(easternParts(at).hour, expectedHour, runAt);
    assert.equal(latestExpectedPriceSession(at), expectedSession, runAt);
  }
});

test('dependency audit requires fresh build proof and remains blocking on policy failure', () => {
  const workflow = load('workflows/pr-ci.yml');
  assert.ok(workflow.on.schedule.length);
  const audit = workflow.jobs['dependency-audit'];
  assert.ok(!audit['continue-on-error']);
  assert.equal(audit.needs, 'verify');
  assert.equal(audit.if, 'always()');
  assert.ok(workflow.jobs.verify.steps.some(step => step.run === 'node scripts/dependency-exposure.js > dependency-exposure.json'));
  assert.ok(audit.steps.some(step => step.run === 'npm run security:audit -- dependency-exposure.json'));
  assert.ok(!audit.steps.some(step => step.run === 'npm ci'));
});

test('Supabase heartbeat always reports the actual check result', () => {
  const steps = load('workflows/supabase-health.yml').jobs.health.steps;
  const check = steps.find(step => step.run === 'npm run health:supabase');
  const summary = steps.find(step => step.run?.includes('workflow-summary.js'));
  assert.ok(check.id);
  assert.equal(summary.if, 'always()');
  assert.ok(summary.env.HEALTH_OUTCOME.includes(`${check.id}.outcome`));
});

test('quality tooling is isolated and shared checks preserve exposure and publisher workflows', () => {
  const pr = load('workflows/pr-ci.yml');
  const shared = load('actions/verify/action.yml').runs.steps.map(step => step.run);
  assert.ok(shared.includes('npm run quality:install'));
  assert.ok(shared.includes('npm run check:fast'));
  assert.equal(pr.permissions.contents, 'read');
  assert.equal(pr.jobs.browser.needs, 'verify');
  assert.ok(pr.jobs.browser.steps.some(step => step.run === 'npm run test:browser'));
  assert.ok(pr.jobs.browser.steps.some(step => step.run?.includes('npm audit --prefix tooling/quality')));
  assert.ok(pr.jobs.verify.steps.some(step => step.run === 'node scripts/dependency-exposure.js > dependency-exposure.json'));
  assert.equal(pr.jobs['dependency-audit'].needs, 'verify');
});

test('every Pages deployment has a build-bound release digest and blocking read-only smoke',()=>{
  const workflow=load('workflows/deploy-pages.yml');const build=workflow.jobs.build;
  const manifest=build.steps.findIndex(step=>step.id==='release');
  const upload=build.steps.findIndex(step=>step.uses?.startsWith('actions/upload-pages-artifact@'));
  assert.ok(manifest>=0&&manifest<upload);
  assert.match(build.outputs.manifest_sha256,/steps\.release\.outputs\.manifest_sha256/);
  const smoke=workflow.jobs.smoke;
  assert.deepEqual(smoke.needs,['build','deploy']);assert.equal(smoke.permissions.contents,'read');assert.equal(smoke.if,undefined);
  assert.ok(!smoke['continue-on-error']);
  assert.match(smoke.steps.at(-1).env.MANIFEST_SHA256,/needs\.build\.outputs\.manifest_sha256/);
  assert.match(smoke.steps.at(-1).env.RELEASE_REVISION,/needs\.build\.outputs\.revision/);
  assert.ok(workflow.jobs.lighthouse.needs.includes('smoke'));
  assert.ok(load('workflows/pr-ci.yml').jobs.verify.steps.some(step=>step.run?.includes('release-integrity.js build')));
});

test('critical mutation regressions are part of the shared verification gate',()=>{
  const steps=load('actions/verify/action.yml').runs.steps;
  assert.ok(steps.some(step=>step.run==='npm run test:mutation'));
});
