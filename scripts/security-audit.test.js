const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateAudit, runRegistryAudit } = require('./security-audit');
// Keep historical approval mechanics covered without retaining an active exception.
const policy = require('./fixtures/historical-braces-exception.json');
const identity = policy.exceptions[0];
const now = new Date('2026-10-12T12:00:00+08:00');
const fingerprint = { lockfileSha256: 'a'.repeat(64), manifestSha256: 'b'.repeat(64), sourceTreeSha256: 'c'.repeat(64) };
const copy = value => JSON.parse(JSON.stringify(value));

test('patched qs handles non-callable string conversion in comma arrays', () => {
  const qs = require('qs');
  assert.doesNotThrow(() => qs.stringify({ values: [{ toString: 42 }] }, { arrayFormat: 'comma' }));
});

test('patched serialization escapes an end-of-function script delimiter', () => {
  const serialize = require('serialize-javascript');
  const value = function sample() {};
  value.toString = () => 'function sample(){}//</script';
  assert.equal(serialize({ value }).toLowerCase().includes('</script'), false);
});

function fixture() {
  const advisory = { name: 'braces', dependency: 'braces', url: identity.url, range: identity.range, severity: 'high', cwe: identity.cwe, cvss: { vectorString: identity.cvssVector } };
  const audit = { auditReportVersion: 2, vulnerabilities: {
    braces: { name: 'braces', severity: 'high', via: [advisory], nodes: identity.nodes },
    micromatch: { name: 'micromatch', severity: 'high', via: ['braces'], nodes: ['node_modules/micromatch'] },
  }, metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 2, critical: 0, total: 2 } } };
  const options = { now, fingerprint, policy: copy(policy), lock: { packages: { 'node_modules/braces': { version: identity.version, integrity: identity.integrity } } }, exposure: { reportVersion: 1, generatedAt: now.toISOString(), ok: true, errors: [], fingerprint: copy(fingerprint), bundle: { javascriptFiles: 1, mappedSources: 1 }, packages: [{ name: 'braces', version: identity.version, integrity: identity.integrity, instances: identity.nodes, toolingPaths: [['react-scripts', 'micromatch', 'braces']] }] } };
  return { audit, options };
}
test('active policy has no withdrawn exception and cannot accept a returning high advisory', () => {
  const activePolicy = require('../config/security-exceptions.json');
  assert.deepEqual(activePolicy.exceptions, []);
  const { audit, options } = fixture();
  const current = { ...options, policy: activePolicy, now: new Date('2026-11-12T00:00:00+08:00') };
  const result = evaluateAudit(audit, current);
  assert.equal(result.ok, false);
  assert.equal(result.accepted.length, 0);
  assert.equal(result.blocked.length, 2);
  assert.deepEqual(result.blocked[0].origins, [{ package: 'braces', advisory: identity.url, range: identity.range, severity: 'high' }]);
  audit.vulnerabilities = {};
  audit.metadata.vulnerabilities = { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 };
  assert.equal(evaluateAudit(audit, current).ok, true);
});

test('accepts only the approved origin and its propagated high entries with fresh proof', () => {
  const { audit, options } = fixture(); const result = evaluateAudit(audit, options);
  assert.equal(result.ok, true); assert.equal(result.accepted.length, 2); assert.equal(result.counts.high, 2);
});
test('expiry is enforced at the exact Taipei deadline and cannot exceed thirty days', () => {
  const { audit, options } = fixture();
  assert.throws(() => evaluateAudit(audit, { ...options, now: identity.expiresAt }), /expired/);
  options.policy.exceptions[0].expiresAt = '2026-11-12T00:00:00+08:00';
  assert.throws(() => evaluateAudit(audit, options), /exceeds 30 days/);
});
test('new advisories, changed severity, range or attack vector block', () => {
  for (const change of [item => { item.url += '-new'; }, item => { item.severity = 'critical'; }, item => { item.range = '<=4.0.0'; }, item => { item.cvss.vectorString = 'different'; }]) {
    const { audit, options } = fixture(); change(audit.vulnerabilities.braces.via[0]);
    if (audit.vulnerabilities.braces.via[0].severity === 'critical') assert.throws(() => evaluateAudit(audit, options), /understates/);
    else assert.equal(evaluateAudit(audit, options).ok, false);
  }
});
test('new unknown high packages and critical propagated entries always block', () => {
  const { audit, options } = fixture();
  audit.vulnerabilities.micromatch.via.push({ name: 'micromatch', dependency: 'micromatch', severity: 'high', url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', range: '*' });
  assert.equal(evaluateAudit(audit, options).ok, false);
  audit.vulnerabilities.micromatch.severity = 'critical'; audit.metadata.vulnerabilities.high--; audit.metadata.vulnerabilities.critical++;
  assert.equal(evaluateAudit(audit, options).ok, false);
});
test('dependency version, integrity and extra nested instances cannot reuse acceptance', () => {
  for (const change of [options => { options.lock.packages['node_modules/braces'].version = '3.0.4'; }, options => { options.lock.packages['node_modules/braces'].integrity = 'different'; }, options => { options.lock.packages['node_modules/tool/node_modules/braces'] = options.lock.packages['node_modules/braces']; }]) {
    const { audit, options } = fixture(); change(options); assert.equal(evaluateAudit(audit, options).ok, false);
  }
});
test('missing, failed, stale or mismatched exposure proof blocks', () => {
  for (const change of [options => { options.exposure = null; }, options => { options.exposure.ok = false; }, options => { options.exposure.generatedAt = '2026-10-01'; }, options => { options.exposure.fingerprint.lockfileSha256 = 'other'; }, options => { options.exposure.fingerprint.sourceTreeSha256 = 'other'; }, options => { options.exposure.bundle.mappedSources = 0; }]) {
    const { audit, options } = fixture(); change(options); assert.equal(evaluateAudit(audit, options).ok, false);
  }
});
test('malformed audit counts, missing origins and originless cycles fail closed', () => {
  for (const change of [audit => { audit.error = {}; }, audit => { audit.metadata.vulnerabilities.high = 0; }, audit => { audit.vulnerabilities.micromatch.via = ['unknown']; }, audit => { audit.vulnerabilities.braces.via = ['micromatch']; }]) {
    const { audit, options } = fixture(); change(audit); assert.throws(() => evaluateAudit(audit, options));
  }
});

test('self-references and mutual cycles retain their reachable approved advisory', () => {
  for (const reverse of [false, true]) {
    for (const cycle of ['braces', 'micromatch']) {
      const { audit, options } = fixture();
      audit.vulnerabilities.braces.via.unshift(cycle);
      if (reverse) audit.vulnerabilities = Object.fromEntries(Object.entries(audit.vulnerabilities).reverse());
      const result = evaluateAudit(audit, options);
      assert.equal(result.ok, true);
      assert.deepEqual(result.accepted.map(item => item.package).sort(), ['braces', 'micromatch']);
      for (const item of result.accepted) assert.deepEqual(item.advisories, [identity.url]);
    }
  }
});

test('cycles collect every origin regardless of package and via order', () => {
  for (const reversePackages of [false, true]) {
    for (const reverseVia of [false, true]) {
      const { audit, options } = fixture();
      audit.vulnerabilities.braces.via.unshift('micromatch');
      audit.vulnerabilities.micromatch.via.push({ name: 'micromatch', dependency: 'micromatch', severity: 'high', url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', range: '*' });
      if (reversePackages) audit.vulnerabilities = Object.fromEntries(Object.entries(audit.vulnerabilities).reverse());
      if (reverseVia) for (const item of Object.values(audit.vulnerabilities)) item.via.reverse();
      const result = evaluateAudit(audit, options);
      assert.equal(result.ok, false);
      assert.equal(result.accepted.length, 0);
      assert.deepEqual(result.blocked.map(item => item.package).sort(), ['braces', 'micromatch']);
    }
  }
});

test('critical origins reached through cycles cannot be excepted or understate severity', () => {
  const { audit, options } = fixture();
  audit.vulnerabilities.braces.via.unshift('micromatch');
  audit.vulnerabilities.micromatch.via.push({ name: 'micromatch', dependency: 'micromatch', severity: 'critical', url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', range: '*' });
  assert.throws(() => evaluateAudit(audit, options), /understates/);
  for (const item of Object.values(audit.vulnerabilities)) item.severity = 'critical';
  audit.metadata.vulnerabilities.high = 0;
  audit.metadata.vulnerabilities.critical = 2;
  const result = evaluateAudit(audit, options);
  assert.equal(result.ok, false);
  assert.equal(result.accepted.length, 0);
  assert.equal(result.blocked.length, 2);
});

test('originless cycles fail closed even for lower-severity findings', () => {
  const { audit, options } = fixture();
  audit.vulnerabilities.braces.via = ['micromatch'];
  for (const item of Object.values(audit.vulnerabilities)) item.severity = 'moderate';
  audit.metadata.vulnerabilities.high = 0;
  audit.metadata.vulnerabilities.moderate = 2;
  assert.throws(() => evaluateAudit(audit, options), /origin/i);
});

test('cycles do not conceal unknown references or malformed originating advisories', () => {
  for (const via of ['unknown', { name: 'micromatch', dependency: 'micromatch', severity: 'high', range: '*' }]) {
    const { audit, options } = fixture();
    audit.vulnerabilities.braces.via.unshift('micromatch');
    audit.vulnerabilities.micromatch.via.push(via);
    assert.throws(() => evaluateAudit(audit, options), typeof via === 'string' ? /unknown package/ : /metadata is invalid/);
  }
});
test('lower-severity findings stay reported without needing a high exception', () => {
  const { audit, options } = fixture();
  audit.vulnerabilities.formatter = { name: 'formatter', severity: 'moderate', via: [{ name: 'formatter', dependency: 'formatter', severity: 'moderate', url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', range: '*' }], nodes: ['node_modules/formatter'] };
  audit.vulnerabilities.micromatch.via.push('formatter'); audit.metadata.vulnerabilities.moderate++; audit.metadata.vulnerabilities.total++;
  const result = evaluateAudit(audit, options); assert.equal(result.ok, true); assert.equal(result.notices.length, 1);
  assert.deepEqual(result.accepted[1].advisories, [identity.url]);
});

test('npm low entries with moderate transitive origins remain non-blocking notices', () => {
  const { audit, options } = fixture();
  audit.vulnerabilities.braces.severity = 'moderate';
  audit.vulnerabilities.braces.via[0].severity = 'moderate';
  audit.vulnerabilities.micromatch.severity = 'low';
  audit.vulnerabilities.braces.via.push('micromatch');
  audit.metadata.vulnerabilities.high = 0;
  audit.metadata.vulnerabilities.moderate = 1;
  audit.metadata.vulnerabilities.low = 1;
  const result = evaluateAudit(audit, options);
  assert.equal(result.ok, true);
  assert.deepEqual(result.accepted, []);
  assert.deepEqual(result.notices, [{ package: 'braces', severity: 'moderate' }, { package: 'micromatch', severity: 'low' }]);
});
test('registry errors, timeouts, nonstandard exit codes and invalid JSON never pass', () => {
  for (const response of [{ status: 2, stdout: '{}' }, { status: 0, stdout: 'invalid' }, { status: 0, stdout: '{"error":{}}' }, { error: new Error('Timeout'), status: null, stdout: '' }]) {
    assert.throws(() => runRegistryAudit(() => response));
  }
});

test('a downgraded aggregate severity cannot hide high or critical originating advisories', () => {
  for (const severity of ['high', 'critical']) {
    const { audit, options } = fixture();
    audit.vulnerabilities.fake = { name: 'fake', severity: 'moderate', nodes: ['node_modules/fake'], via: [{ name: 'fake', dependency: 'fake', severity, url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', range: '*' }] };
    audit.metadata.vulnerabilities.moderate++; audit.metadata.vulnerabilities.total++;
    assert.throws(() => evaluateAudit(audit, options), /understates/);
  }
});

test('duplicate advisory identities with different attack metadata cannot hide behind a matching entry', () => {
  const { audit, options } = fixture();
  const changed = copy(audit.vulnerabilities.braces.via[0]); changed.cvss.vectorString = 'different';
  audit.vulnerabilities.braces.via.unshift(changed);
  assert.equal(evaluateAudit(audit, options).ok, false);
});

test('severity mismatch identifies the originating advisory without allowing deployment', () => {
  const { audit, options } = fixture();
  audit.vulnerabilities.micromatch.severity = 'moderate';
  audit.metadata.vulnerabilities.high--;
  audit.metadata.vulnerabilities.moderate++;
  assert.throws(() => evaluateAudit(audit, options), error => {
    assert.match(error.message, /micromatch \[moderate\] -> braces \[high\]/);
    assert.ok(error.message.includes(identity.url));
    assert.ok(error.message.includes(identity.range.replace(/[\r\n|<>]/g, ' ')));
    assert.ok(error.message.includes(identity.nodes[0]));
    return true;
  });
});
