# Website analytics

All eight Harness Lab websites share PostHog project 771791 in US cloud. The public capture token is deployment configuration, not a personal API credential. Keep personal API keys out of source, browser assets and logs.

The checked-in browser bundle comes from analytics-source/. Its dependencies are pinned in its own lockfile. To rebuild: install that lockfile with scripts disabled, run its build, then copy dist/analytics.js, the SDK license notice and analytics.css into public/. Preserve the consent, privacy, test/internal traffic, host allowlist and November 26, 2027 credit cutoff. Bundle source and tests are retained here for maintenance.

The normal site build requires POSTHOG_PROJECT_TOKEN and POSTHOG_HOST, optionally supplied by the ignored .analytics.env. It writes public capture configuration and instruments every built HTML page. Do not use a personal or project secret API key for capture. Public pages must remain usable if analytics is blocked or fails.

Browser collection is optional. Analytics choices controls the secure consent cookie; Global Privacy Control and Do Not Track override it. No form values, documents, prompts, raw exception messages or URL query strings are collected. Public recordings mask text and inputs and exclude authenticated/private pages. Known campaign tags and referring domains support acquisition analysis.

Use site_id for comparisons. Anonymous visitors on separate domains are separate browser identities; do not label the aggregate as company-wide unique people. Success is recorded only after confirmed actions, not merely button clicks. Revenue is server-reported verified Stripe gross payment activity where an adapter exists, not profit, ARR or the complete company ledger. Payment and run milestones are personless operational records. Staff and verification events are excluded from customer dashboards.

A test URL may use hl_analytics_test with an opaque diagnostic label. It marks the entire tab session as verification traffic. Do not perform purchases or generate paid AI work to test tracking.
