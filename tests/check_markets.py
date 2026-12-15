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
        self.ids = set()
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
        for key in ('href','src'):
            if key in a:
                self.links.add(a[key])


root = Path(sys.argv[1])
directory = root/'markets'
registry = json.loads((directory/'data/universe.json').read_bytes())['instruments']
assert len(registry) == len({item['rawSymbol'] for item in registry}) >= 42
assert '/markets/' in Page(root/'index.html').links
index = Page(directory/'index.html')
assert index.canonical == ['https://goodalexander.com/markets/']
sitemap = (root/'sitemap.xml').read_text()
for item in registry:
    slug = item['slug']
    route = f'/markets/{slug}/'
    assert route in index.links
    p = Page(directory/slug/'index.html')
    assert p.coin == item['rawSymbol']
    assert item['url'] in sitemap
    assert p.canonical == [item['url']] == Page(root/slug/'index.html').canonical
    assert {'market-chart-stage','plot','status','market-search-input'} <= p.ids
    assert item['profileData'] == f'https://goodalexander.com/markets/data/{slug}.json'
    data = json.loads((directory/f'data/{slug}.json').read_bytes())
    assert data['rawSymbol'] == p.coin and data['endDate'] == item['endDate'] and data['perp']
    for link in p.links | index.links:
        assert 'corbanu.com/' not in link, link
        if link.startswith('/'):
            path = root/re.split('[?#]',link,1)[0].lstrip('/')
            assert path.exists(), (slug, link)
print(f'Markets passed for {len(registry)} canonical pages, aliases, data, sitemap and links')
