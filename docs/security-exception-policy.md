# Dependency security policy

## Current policy — 2026-12-04

There are **no active exceptions** in the checked-in policy. The gate uses the current registry audit and requires fresh exposure evidence. Unapproved high findings and every critical finding block. The job summary reports the originating advisories behind blocked entries and rejects a finding whose reported severity understates a high or critical origin. [Active policy](../config/security-exceptions.json) · [Dependency maintenance](dependency-maintenance.md)

## Security review — 2026-10-28

[GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) was withdrawn on October 23 as not practically exploitable and was absent from the October 28 registry audit. The temporary `braces` approval, originally due to expire November 11, was retired. The lockfile retained `braces` 3.0.3.

The old approval is retained only in `scripts/fixtures/historical-braces-exception.json` to exercise expiry, exact identity and exposure checks. The runtime gate loads only `config/security-exceptions.json`. A regression verifies that a returning high finding blocks with the empty current policy, including after the former expiry date. Exposure verification remains mandatory and unchanged.

Hardening updates the existing overrides to `qs` 6.16.1 and `serialize-javascript` ^7.1.4. The exact qs 6.16.0 override prevented Dependabot from resolving a patched version; serialize-javascript's old transitive toolchain edges led its updater toward a react-scripts downgrade. Explicit patched overrides preserve react-scripts 5.0.1 and the Node 22 CI environment. Behavioral regressions cover comma-array conversion and trailing script delimiters. No forced audit fix or toolchain downgrade is used.

At the time, the registry reported [deepmerge GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) as low, with propagated tooling entries. The October review used the locked 4.2.2 release and added no exception or downgrade. [V3 hardening report](v3-hardening.md)

## Historical policy and evidence

The sections below record the original October approval and verification; they do not authorize current risk acceptance.

Implemented with repository-owner authorization on 2026-10-12; verification resumed on 2026-10-13. The security gate remains blocking. It now distinguishes a specific accepted tooling risk from new or changed high/critical findings instead of suppressing the raw audit.

## Exact temporary exception

The October policy permitted only **GHSA-vfj7-8cjw-p6xm**, `braces@3.0.3`, at `node_modules/braces` with its reviewed lockfile integrity. Advisory URL, severity, affected range, CWE and npm CVSS vector had to match. Additional nested instances, versions, integrity values, runtime dependency routes or altered attack metadata were outside the approval.

The original expiration was **2026-11-11 00:00 Asia/Taipei** (2026-11-10 16:00 UTC). Approval cannot be future-dated, exceptions cannot exceed 30 days, and expiration fails the gate. Renewal requires a new owner review and explicit policy change. `CODEOWNERS` requests owner review of enforcement changes. Required owner approval depends on repository branch-protection settings.

The historical approval accepted build and test denial-of-service risk for the scoped `braces` finding. The October audit still reported the moderate `sprintf-js` advisory. The gate retains its configured severity thresholds for development and runtime dependencies.

## Fresh exposure proof

Every PR/manual quality run builds production JavaScript with source maps and runs `scripts/dependency-exposure.js`. The weekly Monday 11:11 Taipei run performs installation, build and exposure checks, but skips the full regression suite and time-sensitive public snapshot acceptance. Its dependency job downloads proof from the same workflow run, then uses `scripts/security-audit.js` to query the current npm registry report without another installation.

The proof must be successful, no older than six hours, and match SHA-256 fingerprints of the current lockfile, package manifest and source tree. Missing maps, vulnerable mapped sources, direct/ambiguous runtime imports or application dependency paths reaching the affected packages fail verification. Production Pages builds run the same exposure verification and security policy directly before uploading the deployable artifact, including snapshot-only deployments.

The originating-advisory graph is checked independently of propagated package counts. Unknown high advisories and all critical findings block. Malformed metadata, understated origin severity, cycles, registry errors, timeouts and invalid JSON fail closed. Current accepted entries and lower-severity findings remain in the job summary; the result says **passed with temporary accepted risk**, not **zero vulnerabilities**.

Source maps and static analysis support review of trusted repository changes; they do not prove safety against deliberately obfuscated code or forged build metadata. Keep untrusted CI runs isolated, avoid privileged credentials in PR checks, and review changes to policy and enforcement. See [exposure evidence](dependency-exposure.md).

## Local check

```powershell
npm run verify
New-Item -ItemType Directory -Force artifacts | Out-Null
node scripts/dependency-exposure.js > artifacts/dependency-exposure.json
npm run security:audit -- artifacts/dependency-exposure.json
```

Regenerate the report after source, manifest or lockfile changes. The audit prints its verdict to stdout and the GitHub job summary; it does not write hidden workspace state. The security-gate regressions are included in `npm run verify` and the shared CI action; `npm run test:security-gate` runs them independently.

## Completion verification — 2026-10-13

- [Final quality workflow](https://github.com/LEO0331/Gridline/actions/runs/38325505496): all 380 regression tests and production build passed; fresh exposure proof transferred between jobs and the dependency security gate passed.
- [Production publication](https://github.com/LEO0331/Gridline/actions/runs/38325498188): regression/build, source exposure, advisory policy, Pages deployment and Lighthouse passed.
- Current exposure verification checked eight browser bundles, 146 mapped sources and 84 runtime source files; no affected package was found in browser/runtime paths.
- The raw registry audit still contains 48 propagated high entries accepted under the one approved advisory and five moderate entries. There were zero unapproved blockers. This is accepted risk, not a clean production dependency graph.
- Regression cases reject expired approval, altered versions/integrity/nodes, changed attack metadata, new high/critical advisories, understated origin severity, inconsistent duplicate advisory records, stale or mismatched proof, registry failures, missing maps and computed/hoisted runtime imports.
- Documentation links and snapshot acceptance passed; existing partial event/news warnings remain disclosed. No main application dependency migration was shipped.
