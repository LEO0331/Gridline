# Event-source decisions

This log records changes to the **active candidate list**, separate from the historical event observations and source-check history. Removing a candidate stops future checks of that URL; it does not erase past snapshots.

The entries record decisions at the time they were made. The active regional providers are Loudoun County News, Oracle corporate news, and Texas Governor. PJM, ERCOT, and Oracle investor-news discovery remain paused. Company research checks issuer-bound SEC release exhibits separately. Consult the published source-health timestamps for current access. [Event discovery](event-discovery.md) · [Company research coverage](company-research-coverage.md)

## December 4, 2026 — expand curated coverage from active publishers

The candidate list added six primary-source records covering Loudoun’s November vote, Oracle’s Texas campus update and New Mexico Project Jupiter statement, and three Texas Governor records on data center audits, water-use reporting, and a project withdrawal. The GitHub Actions runner verified all ten candidates it checked across the three active sources, including these six curated additions. The diagnostic records source access and verification at its run time. Snapshot publication uses the daily ingestion workflow. [GitHub Actions access report](https://github.com/LEO0331/Gridline/actions/runs/47283376747)

## October 5, 2026 — admit Texas Governor after runner verification

The [GitHub Actions access report](https://github.com/LEO0331/Gridline/actions/runs/37271811936) passed Texas Governor listing discovery and verified the representative article “Governor Abbott Directs TCEQ To Halt Data Center Permits,” published September 21, 2026. Texas Governor joins Loudoun County News and Oracle corporate news in daily discovery under its own publisher name. The representative diagnostic article is access evidence, not a manually injected snapshot event; normal daily discovery and article admission rules still apply.

The same report verified three Loudoun and one Oracle corporate article. Oracle OCI Blog RSS/listing/article checks and FERC listing/article checks returned 403. Both connectors remain opt-in diagnostics and receive no daily requests. Oracle OCI Blog had returned 200 locally, demonstrating why local availability alone does not satisfy runner admission. FERC regulatory material and Texas government policy material retain their actual publisher names rather than being relabeled as PJM or ERCOT announcements.

Original PJM, ERCOT and Oracle investor-news endpoints remain paused. Their previously verified events retain original verification dates. This decision changes event discovery only; grid observations, company disclosures and the optional Data.FERC.gov API adapter are separate.

## October 5, 2026 — pause unavailable discovery sources, retain history

At the user's request, new discovery requests to PJM, ERCOT and Oracle investor news are paused following DNS/access failures. Loudoun County News and Oracle's corporate newsroom remain active. Previously verified records remain in Current/Archive according to publication date, with their own last-verification dates. Paused endpoints are excluded from future provider health reports and are not retried or counted as current failures. This change affects event discovery only; EIA PJM demand and SEC company disclosures remain separate data sources.

## October 5, 2026 — add independent official discovery

Daily discovery now includes Loudoun County News RSS with a listing fallback, ERCOT news releases with market notices as fallback, and both Oracle investor news and the corporate newsroom, alongside PJM RSS. The two curated Loudoun candidates remain active and take precedence over discovered duplicates. The retired Oracle earnings candidate remains retired; general earnings headlines do not qualify for the infrastructure event lane.

Local access checks reached Loudoun and Oracle corporate news, received 403 from ERCOT and Oracle investor news, and encountered a PJM DNS failure. These failures are disclosed per provider rather than treating another provider's success as complete coverage. [Discovery rules and runner verification](event-discovery.md) document the bounds and diagnostic workflow.

## September 29, 2026 — retire Oracle Q1 IR page from Events

- **URL:** `https://investor.oracle.com/investor-news/news-details/2026/Oracle-Announces-Q1-Results-Driven-by-Triple-Digit-Growth-in-Cloud-Infrastructure-Revenues/default.aspx`
- **Observed check:** the September 29 source check received `403 Forbidden` and excluded this candidate. The [snapshot commit](https://github.com/LEO0331/Gridline/commit/facf0f3) retains that exclusion in `sourceHealth.events.coverage`.
- **Decision:** remove this exact URL from `server/event-candidates.json`. It cannot pass the accessible-page rule, and quarterly results belong in the company-disclosure research lane rather than the project-decision event lane.
- **Continuing evidence:** SEC filing facts remain available in Company disclosures. The separately sourced Oracle–Abilene–ERCOT relationship remains in the [relationship register](relationship-evidence.md).
- **Scope:** this retires one URL, not all Oracle announcements. The Events page describes only configured sources and does not claim complete coverage of Oracle or U.S. infrastructure news.

The dated `public/data/event-review.json` is an older manual review and is left intact as a record of what was accessible at that time; newer automated source checks take precedence in the live dashboard.
