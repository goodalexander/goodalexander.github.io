"""Check the rendered static site, including local research and all peer destinations."""
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path


class Page(HTMLParser):
    def __init__(self,path):
        super().__init__()
        self.links = set()
        self.briefings = []
        self.ids = set()
        self.id_order = []
        self.canonical = []
        self.coin = None
        self.feed(path.read_text())

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get('rel') == 'canonical':
            self.canonical.append(a['href'])
        if tag == 'body':
            self.coin = a.get('data-coin')
        if 'id' in a:
            self.ids.add(a['id'])
            self.id_order.append(a['id'])
        for key in ('href','src'):
            if key in a:
                self.links.add(a[key])
                if key == 'href' and '/calls/' in a[key]:
                    self.briefings.append(a[key])


root = Path(sys.argv[1])
directory = root/'markets'
registry = json.loads((directory/'data/universe.json').read_bytes())['instruments']
assert len(registry) == len({item['rawSymbol'] for item in registry}) >= 42
assert '/markets/' in Page(root/'index.html').links
index = Page(directory/'index.html')
assert index.canonical == ['https://goodalexander.com/markets/']
assert 'largest-gap' not in index.ids
assert '<th>Venue</th>' not in (directory/'index.html').read_text()
assert not any('/markets/indexes/' in url for url in index.links)
sitemap = (root/'sitemap.xml').read_text()
briefings = set()
for item in registry:
    slug = item['slug']
    route = f'/markets/{slug}/'
    assert route in index.links
    p = Page(directory/slug/'index.html')
    assert p.coin == item['rawSymbol']
    assert item['url'] in sitemap
    assert p.canonical == [item['url']] == Page(root/slug/'index.html').canonical
    assert {'status','market','market-search-input','instrument-select','mid-status'} <= p.ids
    assert {'chart','market-chart-stage','ratio-chart-stage','intraday-stage','today',
            'peer-panel-title','funding-forecast-7d','funding-forecast-1d'} <= p.ids
    order = ['market-chart-stage', 'earnings-options-title', 'peer-panel-title', 'calls',
             'earnings-ledger-title', 'funding-forecast-title', 'ratio-chart-stage', 'market']
    assert [key for key in p.id_order if key in order] == [key for key in order if key in p.ids], slug
    assert (directory/f'data/venues/{slug}.json').is_file()
    assert '/styles.css' in p.links
    assert not any('/ui/research.' in url for url in p.links)
    assert item['profileData'] == f'https://goodalexander.com/markets/data/{slug}.json'
    data = json.loads((directory/f'data/{slug}.json').read_bytes())
    assert data['rawSymbol'] == p.coin and data['endDate'] == item['endDate'] and data['perp']
    assert 'onchainSpot' not in data  # loaded only on request
    assert ('historical-structure-rows' in p.ids) == bool(data.get('earningsOptions'))
    calls = data.get('transcriptBriefings',{}).get('briefings',[])
    assert len(calls) == item['transcriptBriefingCount']
    assert [r['day'] for r in calls] == sorted({r['day'] for r in calls},reverse=True)
    assert sorted(p.briefings) == sorted(c['url'] for c in calls), slug
    meta = json.JSONDecoder().raw_decode((Path(__file__).resolve().parents[1]/'content/markets'/(slug+'.html')).read_text())[0]
    rows = meta.get('earnings', [])
    assert bool(rows) == bool(calls or meta.get('reactions')), slug
    for anchor in ('calls', 'earnings-ledger-title', 'earnings-rows'):
        assert p.id_order.count(anchor) == int(bool(rows)), slug
    assert ('earnings-more' in p.ids) == (len(rows) > 8), slug
    assert ('#calls' in p.links) == ('earnings-rows' in p.ids)
    assert '#earnings-ledger-title' not in p.links
    for row in calls:
        path = row['url']
        assert path in p.links and path.endswith('/'+row['day']+'/')
        briefing = Page(root/path[1:]/'index.html')
        assert briefing.canonical == ['https://goodalexander.com'+path]
        assert '/styles.css' in briefing.links
        anchors = {link[1:] for link in briefing.links if link.startswith('#section-')}
        assert anchors and anchors == {key for key in briefing.ids if key.startswith('section-')}, path
        assert 'market-search-input' in briefing.ids
        briefings.add(path)
    for link in p.links | index.links:
        assert 'corbanu.com/' not in link, link
        if link.startswith('/'):
            path = root/re.split('[?#]',link,1)[0].lstrip('/')
            assert path.exists(), (slug, link)
print(f'Markets passed for {len(registry)} canonical pages, aliases, data, sitemap and links')

assert len(briefings)==json.loads((directory/'data/universe.json').read_bytes())['uniqueBriefingCount']
print('Briefing pages verified',len(briefings))
