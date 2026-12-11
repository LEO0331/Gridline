# Engineering guardrails (PR A)

## Local and CI gates

Node 22/npm 10 remain aligned with CRA and the existing production lock. Quality tools have an independent npm lock in tooling/quality: TypeScript 5.9.3, Playwright 1.65.0 and axe-core 4.13.0, using exact package records from the passing CNA Practice lock at acc2ee56a5fe8e935389a0a8ca09874dd80ea8a1. No root dependency versions or security exceptions change. The browser job audits this isolated tool lock with high/critical findings blocking; the existing current-revision production/exposure audit remains unchanged. The shared regression action installs the isolated tools and runs the fast checks for normal PRs and deployments. Scheduled exposure-only CI remains unchanged.

```sh
npm ci
npm run quality:install
npm run check:fast
npm run audit:exports
npm run verify:demo
npm --prefix tooling/quality exec --no -- playwright install chromium
npm run test:browser
```

The first strict checkJs scope is freshness, scenario normalization and the NYSE calendar, with explicit JSDoc contracts; it is not full application type safety. Keep the separate tsconfig so CRA does not switch compiler modes. Extend the checked scope as PR B introduces data contracts.

The AST lint uses TypeScript's parser for JS/JSX, literal ESM/CommonJS and dynamic imports, unresolved relative imports, browser/server/sensor boundaries, pure financial-module I/O restrictions, centralized Supabase access and raw HTML sinks. Unit fixtures verify allowed and rejected patterns. It is a syntactic lint, not a sandbox. ES named-export inventory includes static imports/reexports and tests, treats namespace/CommonJS consumers conservatively, and is advisory. Dynamic external consumers may be missed. The old robot-demo modules and tracked generated CRA build files were removed; actual production build regenerates build/. No public research artifacts or source observations were edited.

The browser job tests the real static build under /Gridline/, blocks external browser requests and uses committed snapshots (no live provider or Supabase credentials). It exercises navigation, company filters, URL state/reload, language persistence, backtest/report routes and snapshot fallback/retry. It runs axe WCAG A/AA scans at desktop and 390px; selected semantic rules (names, labels, ARIA relationships, alt text, document title/language) block; other findings including contrast are logged for triage, not claimed compliant. The browser runner serves the locked axe script from a page-local, same-origin Playwright route; no inline injection, CSP bypass, production policy modification or deployed test asset is needed. It asserts that axe executes before scanning. Chromium sandbox remains enabled with a runner-scoped AppArmor profile. Existing production Lighthouse policy is unchanged.

## Publication-aware merge enforcement

Current main is unprotected and has no ruleset. Do NOT enable a blanket PR requirement that blocks the daily snapshot publisher or the calendar verified-mode publisher: both use a validated fast-forward direct push and explicitly dispatch Pages. First require application PR review and the three named PR checks, then migrate automated publication to a dedicated restricted GitHub App or a separately reviewed PR-based artifact workflow. Scope the publisher to validated artifact paths, preserve conflict recovery, reject code changes, and review token and bypass permissions. GitHub rulesets cannot by themselves guarantee a bot only edits specific files in every configuration. Test the publication path in a non-production branch/repository before enabling protection. CODEOWNERS is expanded for sensitive data, publication and quality paths; enforcement requires repository settings. No repository settings or live workflows are changed by this PR.

PR B owns observation identity/version compatibility, schema validation, source and temporal contracts, and calculation differential tests. PR C owns staged artifact publication, release integrity, payload budgets, concurrency simulation, mutation checks and every-deployment smoke. CRA migration and full formatter rollout remain separate to avoid unrelated churn.
