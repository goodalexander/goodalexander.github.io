"""Import an approved static Market Lens build. Never fetch or import executable assets."""
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'static/markets/data'
PAGES = ROOT / 'content/markets'


def ingest(source):
    folder = source / 'assets/market-data'
    universe = json.loads((folder/'universe.json').read_bytes())
    items = universe['instruments']
    slugs = {item['slug'] for item in items}
    if not items or len(items) != len(slugs) or any(not re.fullmatch('[a-z0-9-]+', s) for s in slugs):
        raise ValueError('Unexpected asset registry')
    existing = DATA/'universe.json'
    if existing.exists():
        prev = json.loads(existing.read_bytes())
        if universe['generatedAt'] < prev['generatedAt'] or not {i['slug'] for i in prev['instruments']} <= slugs:
            raise ValueError('Refusing to regress the registry or silently drop assets')
    output = {}
    for item in items:
        slug = item['slug']
        raw = (folder/f'{slug}.json').read_bytes()
        data = json.loads(raw)
        if any(item[k] != data[k] for k in ('symbol','rawSymbol','endDate')) or not data['perp']:
            raise ValueError('Mismatched profile ' + slug)
        html = (source/slug/'index.html').read_text()
        section = html.split('<main id="main">',1)[1].split('</main>',1)[0].strip()
        if not section.endswith('</section>') or re.search(r'<(script|iframe|object|embed|style)\b|\son\w+\s*=|javascript:|{{[<%]',section,re.I):
            raise ValueError('Check research markup for ' + slug)
        section = re.sub(r'href="/([a-z0-9-]+)/"', lambda m: f'href="/markets/{m[1]}/"' if m[1] in slugs else m[0], section)
        section = section.replace('<h1 id="chart-title">','<h2 id="chart-title">').replace('Total Returns</h1>','Total Returns</h2>')
        section = section.replace(' · live perps','').replace('Current risk-neutral', 'Snapshot of the risk-neutral')
        section = re.sub('an outlined final candle.*?; faded candles','an outlined final candle is a partial session. Faded candles',section)
        section = section.replace('24h perp changes loading from Hyperliquid','24h perp changes at publication')
        name = item['name']
        symbol = item['symbol']
        meta = dict(title=f'{name} ({symbol})', ticker=symbol, venuecoin=item['rawSymbol'],
                    assetname=name, categoryname=item['category'], through=item['endDate'],
                    description=f'{name} perpetual mark, daily change, trading volume, funding and historical returns.',
                    aliases=[f'/{slug}/'], revision=hashlib.sha256(raw).hexdigest()[:12])
        output[PAGES/f'{slug}.html'] = (json.dumps(meta,ensure_ascii=False,indent=2)+'\n'+section+'\n').encode()
        output[DATA/f'{slug}.json'] = raw
        options = folder/f'{slug}-options.json'
        if options.exists():
            output[DATA/options.name] = options.read_bytes()
        item['url'] = f'https://goodalexander.com/markets/{slug}/'
        item['profileData'] = f'https://goodalexander.com/markets/data/{slug}.json'
    output[existing] = (json.dumps(universe,ensure_ascii=False,indent=2)+'\n').encode()
    for path, data in output.items():
        path.parent.mkdir(exist_ok=True,parents=True)
        path.write_bytes(data)
    print(f'Imported {len(items)} profiles, historical research through {universe["generatedAt"]}')


if __name__ == '__main__':
    ingest(Path(sys.argv[1]))
