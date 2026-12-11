# Data provenance and audit trail

Gridline treats every normalized external record as an auditable observation.

Each observation receives a deterministic `observationId` derived from source, type, entity, observation time and value. The attached `provenance` object records:

- provider and source key;
- primary/market/external data class;
- original source URL when available;
- `observedAt` — price/data observation time, or SEC filing availability date;
- `retrievedAt` — when Gridline fetched it;
- SEC `periodStart`/`periodEnd` and unit separately from filing availability;
- SEC taxonomy/tag, comparison-period metadata, extraction method and issuer-specific concept labels on financial facts;
- lineage identifiers;
- normalization transformation version.

Derived MA5/MA10 signals store the ten price-observation IDs that contributed to the calculation. A source category is recorded, but no arbitrary numerical confidence percentage is assigned. Reported revenue, diluted EPS and supported capex/debt facts are available for the 20-company universe under explicit definitions. Composite company fundamentals, exposure and valuation scores remain unavailable without a validated source method.

## Observed time vs retrieval time

Do not overwrite `observedAt` with ingestion time. Historical prices and grid records preserve their original observation timestamp; SEC facts use the filing-availability date as `observedAt` and preserve the economic reporting period separately. Re-fetching the same observation may update retrieval metadata, but deterministic identity prevents it from becoming a second observation.

This distinction is required for lookback calculations and no-look-ahead validation.

Historical research editions use the snapshot generation timestamp as the evidence cutoff and store market-session dates separately. The report archive retains original evidence dates, availability, and source links after subsequent refreshes. [Research Reports](research-reports.md)

## Market-provider provenance

The public demo can use more than one market-data endpoint. Price observations therefore record the **provider actually used for that ticker/history fetch** and its origin URL. If Stooq is unusable and the Yahoo Finance demo fallback is selected, the normalized observation identifies Yahoo Finance rather than inheriting a generic/stale Stooq label.

For a commercial finance deployment, configure approved/licensed endpoints and keep equivalent provider/origin metadata.

## Degradation and retained data

A degraded refresh never changes missing data into zero. For the static GitHub Pages artifact, observations from a degraded source are retained from the last-known-good committed snapshot. Their original `observedAt`/provenance remain intact while `sourceHealth` records that the latest refresh attempt degraded.

This means the UI can separately answer:

- **What data is being displayed?** — observation provenance;
- **Did the latest provider refresh succeed?** — source health/outcome metadata.

The Data status / 資料狀態 workspace (`#health`) exposes this distinction to demo users instead of silently presenting retained data as newly fetched data.

## Financial and company-release evidence

Financial facts retain reported currency without FX conversion. Quarter, annual, YTD and balance-sheet instant periods are distinct; comparisons require compatible tags, units and reporting durations. Issuer-specific definitions in `server/financial-policy.js` expose lease-inclusive debt, development expenditure and debt totals that include current maturities. Five reviewed debt fields remain not separately reported; no missing value implies zero. Facts older than 400 days are not emitted as fresh financial evidence, and retained historical values are marked stale.

Company releases retain publication, retrieval and automated verification dates separately from the curated profile's manual review date. A corporate release verified through an SEC exhibit retains both its original publisher URL and the effective SEC URL, issuer CIK and accession. Newly discovered SEC announcements are identified separately from mirrors. Short original-language excerpts remain attributed; an English excerpt is not represented as a Chinese translation.

Persisted source checks and discovery cursors describe what was checked, denied, retained or verified through an official fallback. Failed article requests do not advance filing cursors or manufacture a new success timestamp. Incremental announcement history is retained across successful refreshes as well as failures. The static relationship register has its own manual review dates and is not refreshed by these release checks.

## Identity v2 compatibility

New normalized evidence uses `obs_v2_` plus 128 bits of SHA-256 over recursively canonical JSON, including provider, unit, currency, financial period, accession and fact definition. Array order and primitive types are significant. Ingestion builds an identity index from the prior full snapshot and SQLite records: exactly matching semantic evidence retains its existing ID; an ambiguous legacy ID is never reused across distinct identities. New evidence receives a v2 ID. Existing artifacts, archived editions and historical IDs are not rewritten. Retrieval time is not part of identity; this remains a latest-retrieval store, not an archival point-in-time price database. Legacy collisions already overwritten cannot be recovered by this change. The provenance transformation remains v1 with explicit identityVersion for newly normalized rows.
