# Good Alexander on the map

This folder declares the parts of goodalexander.com and the @goodalexander X account for SuperStructure, the map of Post Fiat's products. The map reads these files. Nothing here is published to the website: Hugo builds only `content`, `layouts` and `static`.

## How the site is divided

Every part sits in one of four layers, declared in `product.toml`.

| Layer | What it holds | Parts |
| --- | --- | --- |
| Human-written publication | Text a person writes and edits | `commentary`, `doom-thesis`, `standing-pages` |
| Automated data and AI-generated pages | Charts, tables and summaries rebuilt by jobs | `markets`, `earnings-briefings`, `market-directory-tools`, `trade-ideas`, `navcoin-checkout`, `doom-index` |
| Audience, accounts and measurement | Where readers come from and how they are counted | `x-account`, `newsletter-and-api-signup`, `traffic-measurement` |
| Template, build and delivery | The frame, the build and the speed of every page | `site-template-and-build` |

Each part also carries a stage: `live`, `manual` (a live page whose data is refreshed by hand), `dormant` (a live page whose feed has stopped) or `closed` (shown to readers but not open for use).

## Where the data comes from

This repository is the front end. The jobs that collect market data, run company models and write summaries live in other repositories and publish finished files here. A part's manifest says which files it receives and how old they may get; it does not describe the job. Each `[[kpi]]` entry names a measurement of freshness or speed. They are declared with `source = "no source yet"` until a reader exists, and show as gaps on the map until then.

## Specs

| Part | Spec |
| --- | --- |
| `site-template-and-build` | [docs/specs/site-template-and-delivery-v1.md](../docs/specs/site-template-and-delivery-v1.md) |
| `markets` | [docs/specs/market-profiles-v1.md](../docs/specs/market-profiles-v1.md) |

Both follow the consumer-application spec shape: a user guide, then a technical reference, pinned to a commit. `trade-ideas` and `navcoin-checkout` are core parts with no spec yet; the checker reports both as gaps.

## Checking

```sh
python3 scripts/check-superstructure
```

It fails on a malformed manifest or a declared path that does not exist.

Where one part claims a folder and another claims a single file inside it, the file belongs to the part that names it. `static/markets/data` belongs to `markets` except for `onchainstocks.json`, which `market-directory-tools` names.
