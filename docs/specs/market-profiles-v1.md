# Market profiles and total return charts

Stage: LIVE · Commit: 22d30fc · Tier: 1 · Facts as of 16 December 2026
Open defects: one High (option quotes are twelve days old, see [B4](#b4-verified-defects-and-runtime-uncertainties)).
Manifest: [superstructure/markets/component.toml](../../superstructure/markets/component.toml)

This document describes one part of the site for the map, the internal view of Post Fiat's products that reads the manifest above. "Tier: 1" means a read-only surface, so the sections a transactional surface would need are left out on purpose: A4 (controls), A6 (workflows), B2 (API and persistence) and B3 (prompts).

**Contents**
- [Section A: User Guide](#section-a-user-guide)
- [Section B: Technical Reference](#section-b-technical-reference)

## Section A: User Guide

### A1. Purpose, Non-Goals, Key Terms

A market profile answers one question for a trader: if I had held this instrument as a perpetual swap instead of in the cash market, how different would my return have been, and what is it costing to hold today?

There are 42 profiles at `goodalexander.com/markets/`, in three groups: 29 under Stocks (24 single-company contracts, two of which are for the same company, plus 3 funds and 2 index contracts), 6 commodities and 7 crypto assets. Each profile shows:

- the total return chart, cash against perpetual, from a shared start date;
- the return ratio between the two;
- today's price, updating live;
- a funding forecast;
- a basket of peers and how the instrument compares with it;
- on 34 of the 42, an options section. Seventeen carry an earnings view: the move the options market implied for the company's next earnings date when the quotes were taken. Seventeen carry a term view: straddles at coming expiries, with their implied move, breakevens, volume and open interest. Eight carry no options;
- for stocks, a table of past earnings reactions with links to call briefings.

This component owns the charts, the numbers and the data files behind them. It does not own the call briefings themselves (`earnings-briefings`), the on-chain stocks directory (`market-directory-tools`), or the shared page frame (`site-template-and-build`). It gives no advice and takes no orders. Nothing on a profile can place a trade.

Key terms:

- **Cash market.** Where the stock, commodity or coin itself trades.
- **Perpetual swap, or perp.** A contract that tracks an instrument without an expiry date. It trades on a venue around the clock.
- **Funding.** A payment between holders of a perp, made every hour, that keeps its price near the cash price. A long holder usually pays it.
- **Total return.** Price change plus everything received or paid while holding. For the cash market that includes dividends. For a perp it includes funding.
- **Anchor date.** The first day on which both the cash series and the perp series exist. Both returns are measured from it.
- **Growth of one.** What one dollar became between the anchor date and a given day, with dividends or funding included. A value of 0.65 is a loss of 35%.
- **Return ratio.** The perp's growth of one divided by the cash market's growth of one, on the same day.
- **Total return spread.** The return ratio minus one, as a percentage. A negative number means holding the perp did worse than holding the cash instrument.
- **Oracle price.** The outside reference price a venue uses to settle a perp. It is not a traded price.
- **Mark.** The venue's own reference price for a perp.
- **Session.** One New York trading day.
- **History file.** The one data file a profile loads for its instrument. It holds the daily cash and perp series, the summary figures, the funding forecast, the peer basket and its history, the captured option chain and the list of call briefings.

### A2. What Happens Automatically vs. On Request

Automatically, once a day after the New York close: a publisher outside this repository collects the day's cash closes, perp candles and funding, rebuilds every history file, runs the site's own checks on the result, commits the files, and then reads the public site back to confirm the new date is live.

Automatically, in the reader's browser: the profile loads its history file once. It asks the venue for current prices when the page opens and every 20 seconds while the tab is visible, and it holds a streaming connection for the profile's own contract. The stream is dropped when the tab is hidden or the browser goes offline, and reopened after.

On request: the reader picks a chart range (three months, six months, year to date, or all), picks another instrument from the search box, expands the earnings table, or selects an options structure to see its payoff. Pressing Today swaps the chart for five-minute trades since New York midnight; only then does the page start asking the venue for them, every 20 seconds while that panel and the tab are both visible.

The page writes nothing and asks for no sign-in. A reader with scripts turned off sees the page frame and the earnings table but no charts.

### A3. User Stories

1. **Checking the cost of a perp.** A reader opens the NVIDIA profile. The headline shows the live mark and its change over 24 hours, measured against the venue's previous-day price. The chart opens on the last six months and can be widened to the whole history. The summary states cash and perp total return since the anchor date, 8 December 2025, and the spread between them; those figures do not change with the chart range. The reader sees at a glance whether funding has eaten the return.
2. **Returning before the open.** A reader opens a profile at 08:00 New York time. History runs through yesterday's close. Today's bar is drawn from the venue's midpoint when there is one and its mark otherwise, without funding that has not settled, and the chart tooltip says the value is live. It never fills a gap: if yesterday's history file had not arrived, the page would not draw a bar that bridges the missing session.
3. **History has not updated.** The daily job failed. The reader sees the chart through the last published date. The page decides once, as the history loads, whether to say so. It says nothing while the last perp day is today, or is yesterday and finished. Otherwise, or when the file was built at a different time from the page, a plain line appears under the chart: cash through one date, perp through another, "History update pending. Live quotes appear separately." The live price at the top still works, because it does not depend on the job.
4. **The venue is unreachable.** A price that already arrived stays on screen, dimmed, and the status reads "Stale · last received" with the time. If no price ever arrived the headline keeps its dash and the status reads "Prices unavailable". An old close is never put in its place.
5. **Weighing an earnings trade.** A reader opens the options section on a stock. It shows the move the options market implied for the earnings date that was next when the quotes were taken, a range, and a simulation: what several option structures bought at the quoted premium would have paid, had the stock moved as it did after each past earnings report. It does not rebuild what those options cost in the past. The line above the table gives the date and time of the option quotes used, so the reader knows how old they are. The section keeps showing that earnings date after it has passed, until the option chain itself expires.

### A5. Data Feeds and Visible States

| What the reader sees | Source | Refreshed | Loading | Stale | Failed |
| --- | --- | --- | --- | --- | --- |
| Cash and perp total return chart, return ratio, spread | The history file for the instrument | Daily, after the New York close | Chart area is empty until the file arrives | Decided once, when the file loads: if its build time differs from the page's, or its last perp row is neither dated today nor a finished row dated yesterday, a line under the chart names the last cash date and last perp date and says an update is pending. A missed refresh does not always show the line straight away. A file for the wrong instrument shows the failure message, not this line | "Market history unavailable" with the reason, in place of the chart |
| Live mark, change over 24 hours, open interest, hourly funding | The venue, read by the browser | On load, every 20 s, and by stream | Dashes in place of the figures, and the status "Connecting…" | Dimmed, with "Stale · last received" and a time. In the directory each old price is prefixed "Old". A streamed price is stale after 15 s, a polled one after 45 s, any price when the browser is offline | "Prices unavailable". The price keeps its dash |
| Today's intraday chart | The venue, read by the browser | Every 20 s while visible | "Loading five-minute candles…" | The status line under the chart reads "Refresh unavailable · Last update" with the time of the last good reading | "Today's candles are unavailable. Retrying automatically." |
| Funding forecast | The history file | Daily | "Forecast unavailable" | Shows its own "As of" time | "Forecast unavailable" |
| Peer basket and comparison rows | The history file for the basket's weights and past returns; the venue for today's moves. The directory page and the 24-hour comparison use a second set of weights built into the page at build time | Daily for weights; with each price poll for today's moves | "Waiting for all peer prices" | Peer rows do not use the 15 and 45 second rules. A peer with no price shows a dash and the basket is marked "partial data" | "24h changes unavailable" |
| Options section and structure table | An option chain captured by a separate job and copied into the history file when it is built | When the options refresh runs, which is separate from the daily history job | Section hidden | The section header prints "Chain quote" and the quote time. If the last refresh failed and an older capture was kept, it prints "Retained quote", the quote time and "latest refresh unavailable" | An earnings view is hidden once its chain's expiry date has passed. In a term view each expired straddle is dropped, and the section is hidden when none is left. Dates are compared in UTC |
| Earnings reaction table and briefing links | The history file and the page's own front matter | With each briefing import | Table present in the page file | Shows the rows it has | Table absent only when the instrument has neither call briefings nor recorded earnings reactions |

Two rules are written into the page script. A live price or an oracle price never replaces a historical cash close. And a missing live price is shown as missing, never as the last close. On a chart day with no cash observation the tooltip can show the previous cash close, labelled "Last spot" with its date. The browser test covers part of this: it feeds live and oracle prices of 9999 and checks that no extra daily ratio point appears. It does not check every missing-price case, and the price formatter does not reject every empty value; B4 lists both.

The option quotes on the site at the pinned commit were captured on 4 December 2026 and built into the files on 6 December. The daily history job has refreshed everything else since then, but not the options. The section prints the quote date, so the reader is told, but on 16 December the quotes were twelve days old. This is the High-severity defect in B4: do not size an earnings trade from this section without reading its quote date.

### A7. Privacy, Retention, External Providers

| Feature | Data sent | Provider | Retention | When |
| --- | --- | --- | --- | --- |
| Price poll | The reader's network address and a request for every contract on the venue, or on one of its exchanges. It does not name the profile | Hyperliquid's public information service | Under the venue's policy | On load and every 20 s while the tab is visible |
| Streamed price | The reader's network address and the profile's contract | Hyperliquid | Under the venue's policy | While a profile is open and visible |
| Intraday trades | The reader's network address and the profile's contract | Hyperliquid | Under the venue's policy | After the reader presses Today, every 20 s while visible |

No account, wallet or key is involved. The calls made by every page, for fonts and traffic counting, are listed in the [site template spec](site-template-and-delivery-v1.md).

## Section B: Technical Reference

### B1. Limits, Timeouts, Quotas, Pricing

The pages are free. The venue's public service sets its own request limits, which this repository neither states nor checks.

How the figures are computed, from the fields of the history file:

| Figure | Rule |
| --- | --- |
| Growth of one, field `r` on each daily row | Cumulative total return from the anchor date. Cash rows include dividends. Perp rows include the funding paid or received that day, field `f` |
| Price level, field `c` | The same return path scaled so that the last row equals the latest raw close in US dollars. Scaling changes the level, never the path. Where the cash series is a stand-in for the instrument, it is scaled to the perp's price level instead and labelled a return proxy |
| Return since anchor | Last `r` minus one, for cash and for the perp |
| Return ratio on a day | Perp `r` divided by cash `r`, using only days where both rows are complete and dated on or after the anchor date. A live bar, a partial bar or a day with no cash close gives no ratio |
| Total return spread | Latest return ratio minus one |
| Chart range | Rows before the range start are hidden. The summary figures still measure from the anchor date. The peer basket alone is rebased, to the instrument's level on the first day both appear in the range |
| Funding forecast | A regression fitted on each contract's own history, published with its "as of" time. The method name travels in the file; the fitting code is not in this repository |

Each history file names its cash source in the field `spotReturnSource`. Thirty-one instruments use a US equity market data service: 21 single-company contracts, the 3 funds, the 2 index contracts and 5 of the commodities. The seven crypto assets and gold use thirty-minute exchange bars cut at the New York session. The remaining three single-company contracts use published gross total return series.

| Item | Value | Behaviour at the limit |
| --- | --- | --- |
| Instruments | 42. `tests/check_markets.py` requires at least 42 entries with distinct venue symbols | The deploy workflow does not run that check. Only the daily publisher does, before it commits. A hand-made commit with fewer would deploy |
| History file size | NVDA: 550 KB raw, 99 KB compressed | Loaded once per profile, after the page file |
| Cash history depth | From 2 January 2015 where the instrument existed | Earlier dates are not shown |
| Chart ranges | 3M, 6M (default), YTD, MAX | An empty main chart shows "No observations in this window." An empty ratio chart shows "No anchored spot and swap observations in this window." |
| Live poll interval | 20 s, only while the tab is visible | Polling stops when the tab is hidden |
| Request timeouts | 9.5 s for a venue request, 15 s for the history file | A timed-out venue request leaves the last price to age into the stale state. A timed-out history file shows "Market history unavailable" |
| Stream watchdog | Every 2 s the page checks the stream. It closes it after more than 18 s without a price message for the profile's contract. Reconnection waits one second at first, doubling up to 60 s | Polling continues meanwhile |
| Stale thresholds | 15 s for a streamed price, 45 s for a polled one | The price is dimmed and labelled |
| Live extension of history | A live price may update today's row if that row is already live or partial, or add a row exactly one calendar day after a last row that is not itself live. A complete row for today is never overwritten | Otherwise no live bar is drawn. The pending line is decided once, when the history file loads |
| Options section | An earnings view is hidden once its chain's expiry date has passed; a term view when its last straddle has expired | Reappears with the next capture. Nothing hides it for being old |
| Cache busting | The history file is requested with the page's history version in the address | The version only defeats caching. If the file that arrives was built at a different time from the page, it is still drawn, with the "History update pending" line |

The manifest declares two health measurements: hours since the history was generated, normal at 30 or less and red at 54 or more; and the count of instruments whose last date is behind the last completed session, normal at zero and red at one. The bounds were chosen when this spec was written. After a normal run the history is about 24 hours old by the next one, inside the normal bound. A job that misses one run passes 30 hours, which is amber. It reaches red only if no run succeeds before the last one is 54 hours old, which takes two missed runs. The second measurement turns red as soon as any instrument trails the last completed session. No job collects either measurement yet, so the map shows both as gaps and not as healthy.

### B4. Verified Defects and Runtime Uncertainties

Verified at the pinned commit, most severe first. The owner named in the manifest owns each fix.

| Category | Severity | Affected surface | User impact | Exact cause | Workaround | Recommended fix |
| --- | --- | --- | --- | --- | --- | --- |
| Deployment | High | Options section on 34 instruments | A reader planning an earnings trade sees implied moves and payoffs computed from quotes captured on 4 December 2026. The date is printed, but the section looks current | The option files were last built on 6 December 2026 (`generatedAt`) from quotes taken on 4 December (`chain.quoteAt`). The copy inside each history file carries the same two dates. The daily history update leaves the options files as they were. The separate options refresh has not produced a new capture since | Read the quote date in the section header before using the figures | Restore the options refresh and add an age limit after which the section hides itself |
| Deployment | Medium | All profiles | The daily update depends on one scheduled job on one machine. If it stops, charts freeze with only the small pending line to show it | The publisher and its schedule live outside this repository, so nothing here can show whether it ran | Check the date under the chart | Track the publisher in a repository and add a collector for the two declared measurements |
| Code-vs-code | Medium | Live prices and today's bar | The 15 and 45 second stale limits protect the reader from an old price, and a change could break them without any check failing | `tests/check_markets.py` inspects built pages, the published data files and each profile's front matter. It runs none of the page scripts. `tests/check_market_browser.py` replays live quotes against history that is current, one day old and six days old, and checks that only the one-day case extends the chart and that the six-day case shows the pending line. It checks that going offline shows the stale status. It does not let 15 or 45 seconds pass to test the time limits, and it is not part of the deploy. Separately, the price formatter in `lens.js` turns an empty value into zero before formatting | Review the stale rule in `quotes.js` by hand on every change, and run the browser test before publishing | Add a browser test that ages a quote past each limit, and run the browser test in the deploy |
| Deployment | Medium | Options section | The earnings view names an earnings date as upcoming after that date has passed | The page hides the view by the chain's expiry only; nothing compares the earnings date with today | Read the earnings date against the calendar | Hide or relabel the view once its earnings date has passed |
| UX/design | Low | Peer comparison | The peer basket's history and the 24-hour comparison use two sets of weights, so the two can disagree about which peers matter | History weights travel in the history file; 24-hour weights come from `data/marketpeers.json` at build time | None | State both sets on the page, or use one |
| UX/design | Low | Profile with scripts off | Charts do not render and nothing says why | Charts are drawn by script only | None | Add a short notice in the page file for readers without scripts |
| Code-vs-code | Low | Venue detail files | `data/venues/<slug>.json` must exist for the build check to pass, but the profile no longer loads it | The profile UI stopped using venue details; the check still requires the file | None needed | Drop the files and the check together, or restore the panel |

Not provable from source:

- Whether the daily job ran today. The files prove only the last time it succeeded.
- Whether the venue's public service is answering from a given reader's network.
- Whether the cash price source delivered a complete session. The publisher runs two checks before it commits: this repository's `tests/check_markets.py`, and a session-completeness check of its own that is not in this repository.

### B5. Code, Schema, Route, Test Map

| Responsibility | Authoritative file |
| --- | --- |
| Profile and directory layouts | `layouts/markets/single.html`, `list.html`, `baseof.html` |
| Chart sections on a profile | `layouts/partials/markets/lens.html`, `peers.html`, `search.html`. The earnings partial and the briefing layout belong to `earnings-briefings`; `tool.html` and the on-chain catalogue belong to `market-directory-tools` |
| Total return chart, ratio chart, options, funding, peers | `static/markets/ui/lens.js`, `lens.css` |
| Live marks and stale rules | `static/markets/ui/quotes.js` |
| Intraday chart | `static/markets/ui/intraday.js` |
| Instrument search | `static/markets/ui/search.js` |
| Instrument registry | `static/markets/data/universe.json` |
| History file per instrument | `static/markets/data/<slug>.json`. This is the only data file a profile requests |
| Captured option chain | `static/markets/data/<slug>-options.json`. An input to the history build; the browser never requests it |
| Profile page per instrument | `content/markets/<slug>.html` |
| Importer for briefings and histories | `scripts/import_market_profiles.py` |
| Importer for the 24-hour peer weights | `scripts/import_market_peers.py`, writing `data/marketpeers.json`, which Hugo reads at build time |
| Operator notes | `docs/markets.md` |

Main top-level fields of a history file, version 2. Further fields record the cash source, the observation cut-off, session status, precision, scaling and the closing anchors:

| Field | Holds |
| --- | --- |
| `symbol`, `rawSymbol`, `name`, `assetClass`, `category` | Identity. `rawSymbol` is the venue's exact contract name and must equal the page's own |
| `generatedAt`, `endDate` | When the file was built and the last session it covers. The page compares `generatedAt` with the version it was built for |
| `anchorDate`, `spotStart`, `perpStart` | The shared start date and the first date of each series |
| `spot` | Daily cash rows: date `d`, level `c`, growth of one `r`, observation time `t`, status `s` |
| `perp` | Daily perp rows: date `d`, open, high, low and close, growth of one `r`, funding `f`, status `s` |
| `summary` | Cash and perp return since anchor, total return spread, latest funding |
| `fundingForecast` | One-day and seven-day forecasts with method names and "as of" time |
| `peerMapping`, `peer` | The peer basket, its weights and method notes, and its daily history |
| `earningsOptions` | The captured option chain, the implied distribution and past earnings outcomes. Absent on 8 instruments |
| `transcriptBriefings` | Dates and addresses of the call briefings for this instrument |

Routes: `/markets/` is the directory. `/markets/<slug>/` is a profile. `/<slug>/` is a short alias that carries the same canonical address. `/markets/data/universe.json` and `/markets/data/<slug>.json` are public and machine readable.

Tests: `tests/check_markets.py` checks a finished build. It confirms that every registry entry has a profile, a canonical address, a sitemap entry and a matching history file, that the sections appear in a fixed order, that every briefing link resolves, and that neither the directory nor any profile links to Corbanu, the separate site these profiles were moved from. It does not apply that last rule to briefing pages or to the rest of the site. `tests/check_market_browser.py` drives a local copy in a browser. Neither runs in the deploy workflow; the daily publisher runs the first before it commits. The browser test covers the rule against bridging a missing session and the offline stale state. Nothing tests the 15 and 45 second limits.

Adjacent specs: [Site template, build and delivery](site-template-and-delivery-v1.md).
