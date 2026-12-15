"""Check the remaining market tools and verify retired routes stay unpublished."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
import json
import sys


class Tool(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.urls = []
        self.canonical = []
        self.feed(path.read_text())

    def handle_starttag(self, tag, attrs):
        node = dict(attrs)
        if node.get('rel') == 'canonical':
            self.canonical.append(node['href'])
        for key in ('src','href'):
            if key in node:
                self.urls.append(node[key])


root = Path(sys.argv[1])
origin = 'https://goodalexander.com'
source = Path(__file__).resolve().parents[1]
routes = [json.JSONDecoder().raw_decode(f.read_text())[0]['url']
          for f in (source/'content/markets').glob('tool-*.html')]
assert len(set(routes)) == len(routes)
assert {'/markets/indexes/', '/markets/indexes/library/', '/markets/indexes/mine/',
        '/markets/onchainstocks/'} <= set(routes)
retired = ('posts', 'portfolio', 'api', 'terminal', 'ai-capital-stack', 'tools/posts',
           'data/ai-capital-stack.json', 'tools/terminal.js', 'tools/api-checkout.js',
           'tools/ai-capital-stack.js', 'tools/corbanu-portfolio.js', 'tools/corbanu-portfolio-page.js')
for subpath in retired:
    assert not (root/'markets'/subpath).exists(), subpath
for file in (root/'markets').rglob('index.html'):
    html = file.read_text()
    assert not any('/markets/'+name+'/' in html for name in retired[:5]), file
count = 0
for route in routes:
    path = root/route.lstrip('/')/'index.html'
    page = Tool(path)
    assert page.canonical == [origin+route], route
    assert '/markets/' in page.urls
    assert not any('/ui/quotes.js' in url for url in page.urls)
    for url in page.urls:
        target = urlsplit(urljoin(origin+route,url))
        if target.hostname != 'goodalexander.com':
            continue
        filename = root/target.path.lstrip('/')
        if filename.is_dir():
            filename = filename/'index.html'
        assert filename.is_file(), (route,url)
        count += 1
print(f'Checked {len(routes)} market tools with {count} local URLs')
