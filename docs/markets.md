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
The trade chart uses the last 24 hours of 15-minute venue candles and refreshes once per minute.
The chart and mark can differ. Oracle references are separate from cash closes.
Quote times are browser receipt times in UTC. Streaming quotes expire after 15 seconds and
polled quotes after 45 seconds. Connectivity loss marks prices stale. A missing price stays blank.
No Bloomberg service, subscription credentials or Corbanu web server are required for live quotes.

## Historical research

The December 9 research edition came from the published Market Lens artifact at
CorbanuCore/CorbanuCore.github.io revision 13408992597bea181cf7b81b5901dc2ae7f42dd9.
The data and panels live here. Each panel has its own observation window. Never replace a
historical cash observation with a live oracle or perpetual mark.

To accept a new historical edition, run the importer against a reviewed static Market Lens
build directory containing assets/market-data and the corresponding profile HTML. It can
consume a local build before publication. It has no runtime dependency on a remote site.
Review the data and page diff, especially any changes to tickers, aliases and panel HTML.
The importer deliberately leaves the renderer, navigation and quote code under this site's control.

    python3 scripts/import_market_profiles.py /path/to/approved-build
    hugo --minify --baseURL https://goodalexander.com/ --destination /tmp/ga-check
    python3 scripts/test_homepage_index.py /tmp/ga-check
    python3 tests/check_markets.py /tmp/ga-check

Publish the reviewed source to master. Verify the Pages deployment and the public registry,
then check a native crypto and a Trade.xyz profile with the browser online and offline.
Old Corbanu pages should retain canonical links to goodalexander.com when regenerated.
