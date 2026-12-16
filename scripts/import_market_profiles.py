"""Build native profile metadata and readable, dated call notes from approved research."""
import argparse
import html
import json
from datetime import date, timedelta, datetime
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


def extract_reactions(body):
    """Keep measured returns from the imported table. Calls come from the approved packet."""
    tables, marker, ledger = body.partition('<section class="earnings-ledger"')
    if not marker:
        return tables, [], False
    tbody = ledger.split('<tbody>', 1)[1].split('</tbody>', 1)[0]
    reactions = []
    for row in re.findall(r'<tr>(.*?)</tr>', tbody, re.S):
        fields = re.match(r'<td><strong>([^<]+)</strong></td><td class="(positive|negative|pending)">([^<]+)</td><td>([^<]+)</td>', row)
        if not fields:
            raise ValueError('Unrecognized earnings row')
        day, status, move, period = fields.groups()
        if status == 'pending':
            continue  # A pending call is already present in the transcript packet.
        reactions.append(dict(day=datetime.strptime(day, '%b %d, %Y').date().isoformat(),
                              move=move, period=html.unescape(period)))
    if not reactions or len(reactions) != len({r['day'] for r in reactions}):
        raise ValueError('Missing or duplicate earnings reactions')
    return tables.rstrip(), reactions, 'Where precise release timing is unavailable' in ledger


def earnings_rows(reactions, calls):
    """Join a reaction to at most one briefing, giving exact dates first priority."""
    remaining = {c['day']: c for c in calls}
    rows = []
    for event in sorted(reactions, key=lambda r: r['day'] not in remaining):
        day = event['day']
        match = remaining.pop(day, None)
        if not match and event['period'] != '—':
            # The filing and transcript can fall on different days of the same week.
            nearby = [c for c in remaining.values() if c['period'] == event['period']
                      and abs((date.fromisoformat(c['day']) - date.fromisoformat(day)).days) <= 7]
            if len(nearby) == 1:
                match = remaining.pop(nearby[0]['day'])
        row = dict(event)
        if match:
            row['url'] = match['url']
            if match['day'] != day:
                row['callday'] = match['day']
            if match['period'] != 'Earnings call':
                row['period'] = match['period']
        rows.append(row)
    rows.extend(remaining.values())
    return sorted(rows, key=lambda r: r['day'], reverse=True)


def research_tables(source, slug):
    """Bring over only the published research tables, never site chrome or scripts."""
    profile = (source.parent.parent/slug/'index.html').read_text()
    start = profile.index('<section class="earnings-options-panel"') if '<section class="earnings-options-panel"' in profile else profile.index('<section class="peer-panel"')
    body, reactions, wide = extract_reactions(profile[start:profile.index('<section class="funding-forecast"',start)].strip())
    body = re.sub(r'href="/([a-z0-9-]+)/"',r'href="/markets/\1/"',body)
    body = re.sub(r'(\d{4}-\d\d-\d\d)T[\d:.]+Z',r'\1',body)
    body = body.replace('Kimi K3 · Market Lens universe','Peer comparison')
    body = body.replace('Current risk-neutral','Snapshot of the risk-neutral').replace('Current listed-options','Dated listed-options')
    # Keep the option selector compact. Historical payout calculations still use the full chain.
    body = body.replace('<th>What you buy</th><th>Total ask</th>', '<th>Expiry</th>')
    body = body.replace('<th>Term</th><th>Expiry</th>', '<th>Straddle</th><th>Expiry</th>')
    body = body.replace('colspan="6">Replaying', 'colspan="5">Replaying')
    body = body.replace('colspan="9">Loading ATM', 'colspan="8">Loading ATM')
    body = body.replace('Snapshot of the risk-neutral distribution plus quoted structures replayed around prior earnings.',
                        'Select a trade to see its payout on the chart.')
    body = re.sub(r'<header>\s*<div><span>[^<]+</span><h3 id="historical-plays-title">.*?</header>', '', body, flags=re.S)
    body = body.replace('aria-labelledby="historical-plays-title"', 'aria-label="Option strategies"')
    body = body.replace('24h perp changes loading from Hyperliquid','24h changes unavailable until connected')
    body = body.replace('<tr ', '\n<tr ').replace('</tr><tr>', '</tr>\n<tr>')
    if re.search(r'<(script|iframe|object|embed|style|details|link|form)\b|\son\w+\s*=|javascript:|{{|href="(?!/markets/[a-z0-9-]+/(?:calls/[\d-]+/)?")',body,re.I):
        raise ValueError('Unrecognized markup for '+slug)
    return '\n'+'\n'.join(line.rstrip() for line in body.splitlines())+'\n', reactions, wide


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
                    spotthrough=data['spot'][-1]['d'], perpthrough=data['perp'][-1]['d'],
                    historyversion=data['generatedAt'],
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
            meta['description'] = f'{name} market price, earnings call briefings and historical returns.'
            data['transcriptBriefings'] = dict(generatedAt=packet['generatedAt'],count=len(calls),
                                             transcriptDates=sorted(dates),briefings=calls)
        item['transcriptBriefingCount'] = len(calls)
        total += len(calls)
        path = PAGES/(slug+'.html')
        if source.resolve()!=DATA.resolve():
            tables, reactions, wide = research_tables(source,slug)
            venues = data.pop('onchainSpot')
            files[DATA/'venues'/filename] = json.dumps(venues,ensure_ascii=False,separators=(',',':'))+'\n'
        else:
            page = path.read_text()
            saved, offset = json.JSONDecoder().raw_decode(page)
            tables = '\n'+page[offset:].lstrip('\n')
            reactions = [{key: row[key] for key in ('day', 'move', 'period')}
                         for row in saved.get('earnings', []) if row.get('move')]
            wide = saved.get('widewindow', False)
        meta['options'] = bool(data.get('earningsOptions'))
        if reactions or calls:
            meta['earnings'] = earnings_rows(reactions, calls)
            meta['widewindow'] = wide
        meta['reactions'] = bool(reactions)
        files[DATA/filename] = json.dumps(data,ensure_ascii=False,separators=(',',':'))+'\n'
        files[path] = encode(meta)+tables
        options = source/f'{slug}-options.json'
        if options.exists() and options.parent!=DATA:
            files[DATA/options.name] = options.read_text()
    if source.resolve()!=DATA.resolve():
        moves = json.loads((source/'significant_moves.json').read_text())
        if {row['slug'] for row in moves['entries']} != slugs:
            raise ValueError('Incomplete directory')
        files[ROOT/'data/marketmoves.json'] = encode({row['slug']: {k:row[k] for k in
            ('change7dPct','divergence7dPct','sevenDayFundingAprPct','observedAt','peers')} for row in moves['entries']})
    universe['transcriptBriefingCount'] = total
    universe['uniqueBriefingCount'] = len(notes)
    universe['briefingsGeneratedAt'] = packet['generatedAt']
    files[DATA/REGISTRY] = encode(universe)
    for path, text in files.items():
        if not path.exists() or path.read_text()!=text:
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_text(text)
    print(f'{len(slugs)} markets, {len(notes)} distinct briefings, {total} call links')


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('packet',type=Path)
    parser.add_argument('--data',type=Path,default=DATA)
    args=parser.parse_args()
    publish(json.loads(args.packet.read_bytes()),args.data)
