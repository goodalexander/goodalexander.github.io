"""Build native profile metadata and readable, dated call notes from approved research."""
import argparse
import html
import json
from datetime import date, timedelta
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'static/markets/data'
PAGES = ROOT / 'content/markets'
REGISTRY = 'universe.json'


def encode(value):
    return json.dumps(value, ensure_ascii=False, indent=2) + '\n'


def render_note(markdown):
    """Only publish the summary. Ignore provider text, prompts, and internal metadata."""
    if re.search(r'/home/|{{|https?://|\b(?:sk-or-|BEGIN PRIVATE KEY)', markdown):
        raise ValueError('Unexpected briefing content')
    def inline(text):
        return re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', html.escape(text))
    parts = []
    listing = False
    for line in map(str.strip, markdown.splitlines()):
        bullet = line.startswith(('- ', '* '))
        if listing != bullet:
            parts.append('<ul>' if bullet else '</ul>')
            listing = bullet
        if bullet:
            parts.append('<li>' + inline(line[2:]) + '</li>')
        elif line.startswith('## '):
            parts.append('<h2>' + inline(line[3:]) + '</h2>')
        elif line:
            parts.append('<p>' + inline(line) + '</p>')
    if listing:
        parts.append('</ul>')
    return '\n'.join(parts) + '\n'


def returns(data):
    spot, perp = [{date.fromisoformat(r['d']):r['r'] for r in data[key] if r.get('r') and r['r']>0}
                  for key in ('spot','perp')]
    days = sorted(spot.keys() & perp.keys())
    if not days:
        return []
    end = days[-1]
    table = []
    for span in (7,30,90,180,365):
        start = max((day for day in days if day <= end-timedelta(days=span)), default=None)
        if start and (end-start).days <= span+6:
            row = {'start':str(start),'end':str(end)}
            for name, series in [('spot',spot), ('perp',perp)]:
                row[name] = f'{(series[end]/series[start]-1)*100:+.2f}%'
            table.append(row)
    return table


def publish(packet, source):
    old = json.loads((DATA/REGISTRY).read_bytes())
    universe = json.loads((source/REGISTRY).read_bytes())
    slugs = {x['slug'] for x in universe['instruments']}
    if (len(slugs) != len(universe['instruments']) or universe['generatedAt'] < old['generatedAt']
        or not {i['slug'] for i in old['instruments']} <= slugs):
        raise ValueError('Refusing to regress or duplicate markets')
    files = {}
    notes = set()
    total = 0
    for item in universe['instruments']:
        slug, symbol = item['slug'], item['symbol']
        if not re.fullmatch('[a-z0-9-]+',slug):
            raise ValueError(slug)
        name = item['name']
        filename = slug + '.json'
        data = json.loads((source/filename).read_bytes())
        if any(item[k] != data[k] for k in ('symbol','rawSymbol','endDate')):
            raise ValueError('Wrong historical data for '+slug)
        item['url'] = f'https://goodalexander.com/markets/{slug}/'
        item['profileData'] = f'https://goodalexander.com/markets/data/{filename}'
        meta = dict(title=f'{name} ({symbol})', ticker=symbol, venuecoin=item['rawSymbol'],
                    assetname=name, categoryname=item['category'], through=item['endDate'],
                    description=f'{name} perpetual mark, funding, historical returns and related markets.',
                    aliases=[f'/{slug}/'], returns=returns(data), reference=data['spotReferenceSymbol'],
                    proxy=data['spotDisplay']['mode']!='raw_terminal_price',
                    peers=[p['ticker'] for p in (data.get('peerMapping') or {}).get('peers',[])
                           if p['ticker'].lower() in slugs and p['ticker']!=symbol])
        issuer = 'SKHX' if symbol=='SKHY' else symbol
        summaries = sorted(packet['summaries'].get(issuer, []),key=lambda x:x['transcriptDate'],reverse=True)
        # Both provider records refer to the same fiscal quarter. Use the accepted
        # EarningsCall date, also confirmed by the historical earnings event.
        summaries = [r for r in summaries if (issuer,r['transcriptDate'])!=('TSLA','2026-10-28')]
        previous = json.loads((DATA/filename).read_bytes()) if (DATA/filename).exists() else {}
        dates = {r['transcriptDate'] for r in summaries}
        required = set((previous.get('transcriptBriefings') or {}).get('transcriptDates',[]))
        if issuer=='TSLA':
            required.discard('2026-10-28')
        if not required <= dates or len(summaries)!=len(dates):
            raise ValueError('Missing or duplicate call for '+issuer)
        calls = []
        for row in summaries:
            day = row['transcriptDate']
            if row['ticker']!=issuer or date.fromisoformat(day)>date.today():
                raise ValueError('Wrong call record')
            fiscal = f"Q{row['fiscalQuarter']} FY{row['fiscalYear']}" if row['fiscalQuarter'] and row['fiscalYear'] else 'Earnings call'
            url=f'/markets/{issuer.lower()}/calls/{day}/'
            calls.append(dict(day=day,period=fiscal,url=url))
            if issuer!=symbol:
                continue
            notes.add(url)
            head = dict(title=f'{name} · {fiscal}',assetname=name, ticker=issuer,period=fiscal,
                        day=day, url=url, layout='briefing', type='markets',_build={'list':'never'},
                        description=f'{name} earnings call briefing for {day}.')
            files[PAGES/f'call-{slug}-{day}.html'] = encode(head)+render_note(row['summaryMarkdown'])
        if calls:
            meta['calls'] = calls
            meta['description'] = f'{name} market price, earnings call briefings and historical returns.'
            data['transcriptBriefings'] = dict(generatedAt=packet['generatedAt'],count=len(calls),
                                             transcriptDates=sorted(dates),briefings=calls)
        item['transcriptBriefingCount'] = len(calls)
        total += len(calls)
        data.pop('onchainSpot',None)
        files[DATA/filename] = json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n'
        files[PAGES/(slug+'.html')] = encode(meta)
        options = source/f'{slug}-options.json'
        if options.exists() and options.parent!=DATA:
            files[DATA/options.name] = options.read_text()
    universe['transcriptBriefingCount'] = total
    universe['uniqueBriefingCount'] = len(notes)
    universe['briefingsGeneratedAt'] = packet['generatedAt']
    files[DATA/REGISTRY] = encode(universe)
    for path, text in files.items():
        if not path.exists() or path.read_text()!=text:
            path.write_text(text)
    print(f'{len(slugs)} markets, {len(notes)} distinct briefings, {total} call links')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('packet',type=Path)
    parser.add_argument('--data',type=Path,default=DATA)
    args=parser.parse_args()
    publish(json.loads(args.packet.read_bytes()),args.data)
