# Asset profiles

Use https://goodalexander.com/markets/ for discovery. The machine-readable directory at
https://goodalexander.com/markets/data/universe.json supplies each canonical URL, JSON URL and
exact venue symbol. The short /nvda/ form is an alias. Use the namespaced URL for links.
Existing commentary and model API URLs remain unchanged.

## Current prices

The browser queries the public Hyperliquid info endpoint once per venue on load and every
20 seconds while visible. A profile also subscribes to activeAssetCtx for its exact contract.
The headline uses markPx. Its 24-hour change uses prevDayPx. USD open interest is contract
open interest times the mark. Hourly funding is displayed as a percentage.
Oracle references are separate from cash closes.
Quote times are browser receipt times in UTC. Streaming quotes expire after 15 seconds and
polled quotes after 45 seconds. Connectivity loss marks prices stale. A missing price stays blank.
No Bloomberg service, subscription credentials or Corbanu web server are required for live quotes.

## Historical research

The December 9 research edition came from the published Market Lens artifact at
CorbanuCore/CorbanuCore.github.io revision 13408992597bea181cf7b81b5901dc2ae7f42dd9.
The data and panels live here. Each panel has its own observation window. Never replace a
historical cash observation with a live oracle or perpetual mark.

## Earnings calls

The profile shows four recent briefings and expands to the complete available list.
Each date has its own reading page. The two SK hynix contracts link to the same issuer.
The Oct 21, 2026 Tesla call uses the accepted date and earnings event, excluding
a duplicate provider date for the same quarter. These pages contain generated summaries of the transcripts.
Only the rendered summaries and public metadata belong in this repository.

Run the importer against the current approved analyst packet. To update historical
returns as well, pass --data with the path to the new market-data directory.
The importer accepts data without copying HTML, CSS or JavaScript from the old site.

    python3 scripts/import_market_profiles.py /path/to/transcript_summaries.json
    hugo --minify --baseURL https://goodalexander.com/ --destination /tmp/ga-check
    python3 scripts/test_homepage_index.py /tmp/ga-check
    python3 tests/check_markets.py /tmp/ga-check

Serve that build locally and run tests/check_market_browser.py with its local URL.
Review source changes and publish to master. Check the public directory, live price,
the latest briefing and the archive of earlier calls after deployment.
