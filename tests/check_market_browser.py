"""Run against a locally served Hugo build with Playwright and Chromium installed."""
from datetime import date, datetime, timedelta, timezone
import json
import re
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

base = sys.argv[1].rstrip('/')
assert base.startswith(('http://localhost:', 'http://127.0.0.1:'))
registry = (Path(__file__).resolve().parents[1]/'static/markets/data/universe.json').read_text()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    page = browser.new_page(viewport={'width':375,'height':840})
    page.add_init_script('window.WebSocket = undefined')
    def route(r):
        if r.request.url == 'https://api.hyperliquid.xyz/info':
            body = r.request.post_data_json
            if body.get('type') == 'metaAndAssetCtxs':
                payload = [{'universe':[{'name':'BTC'}]},[{'markPx':'99','prevDayPx':'100'}]]
                return r.fulfill(json=payload, headers={'Access-Control-Allow-Origin':'*'})
        if not r.request.url.startswith(base+'/') or '/data/nvda.json' in r.request.url:
            return r.abort()
        if r.request.url.endswith('/data/universe.json'):
            return r.fulfill(json=json.loads(registry))
        return r.continue_()
    page.route('**/*',route)
    # Simulate a query typed while the directory is still downloading.
    page.add_init_script("""document.addEventListener('DOMContentLoaded', () => {
      const el = document.querySelector('#market-search-input');
      el.focus(); el.value = 'BTC'; el.dispatchEvent(new Event('input'));
    }, {once:true});""")
    page.goto(base+'/markets/nvda/')
    page.locator('#market-search-results li').first.click()
    page.wait_for_url(base+'/markets/btc/')
    page.wait_for_selector('#market-chart-stage svg')
    page.wait_for_selector('#ratio-chart-stage svg')
    assert page.locator('#venues').count() == 0
    options = page.locator('.earnings-options-panel')
    if options.is_visible():
        assert not re.search(r'\b(?:bid|ask|offer|spread)s?\b', options.inner_text(), re.I)
        assert page.locator('.historical-table-scroll').evaluate('el => el.scrollWidth <= el.clientWidth')
        row = options.locator('[data-structure-index]').last
        row.press('Enter')
        assert row.get_attribute('aria-selected') == 'true'
        # Selecting a contract exposes its labels even on a horizontally scrolled chart.
        assert page.locator('#market-chart-stage').evaluate("""stage => {
          const viewport = stage.parentElement.getBoundingClientRect();
          const levels = [...stage.querySelectorAll('.options-level-label')];
          const guides = [...stage.querySelectorAll('.options-strike-line,.options-breakeven-line')];
          return levels.length >= 2 && levels.length === guides.length &&
            levels.every(label => {
              const box = label.getBoundingClientRect();
              return box.left >= viewport.left && box.right <= viewport.right;
            }) && guides.every(line => getComputedStyle(line).vectorEffect === 'non-scaling-stroke'
              && parseFloat(getComputedStyle(line).strokeWidth) >= 2 && line.getBoundingClientRect().width >= 100);
        }""")
        page.locator('[data-distribution-center="perp"]').click()
        assert 'PERP' in page.locator('.options-scale-label').text_content()
    page.locator('[data-range="3M"]').click()
    assert page.locator('[data-range="3M"]').get_attribute('aria-pressed') == 'true'
    page.locator('#market-chart-stage').press('Home')
    assert page.locator('#market-chart-stage .chart-tooltip').is_visible()
    page.wait_for_selector('#status.ok')
    assert page.locator('#instrument-select option').count() == len(json.loads(registry)['instruments'])
    assert page.locator('#instrument-select').input_value() == '/markets/btc/'
    assert page.locator('[data-mid]').inner_text() == '$99.00'
    assert page.locator('[data-price]').inner_text() == '$99.00'
    assert page.locator('[data-change]').inner_text() == '-1.00%'
    assert page.evaluate('document.documentElement.scrollWidth') <= 375
    page.context.set_offline(True)
    page.wait_for_function("document.querySelector('#status').textContent.includes('Stale')")
    # Replay a quotation against an old snapshot. A live quote must never
    # create a multi-day jump or turn a missing cash close into an oracle close.
    nvda = json.loads((Path(__file__).resolve().parents[1]/'static/markets/data/nvda.json').read_bytes())
    end = date.fromisoformat(nvda['perp'][-1]['d'])
    for offset in (0, 1, 6):
        p = browser.new_page()
        p.add_init_script('window.WebSocket = undefined')
        p.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base+'/') else r.abort())
        # At 01:00 UTC the New York trading date is still the previous day.
        p.clock.set_fixed_time(datetime.combine(end + timedelta(days=offset+1), datetime.min.time(),
                                                tzinfo=timezone.utc) + timedelta(hours=1))
        p.goto(base+'/markets/nvda/')
        p.wait_for_selector('#market-chart-stage svg')
        p.evaluate("""window.dispatchEvent(new CustomEvent('markets:quote',
          {detail:{midPx:'119.53',oraclePx:'119.40'}}))""")
        p.wait_for_timeout(1000)
        p.locator('#market-chart-stage').press('End')
        last = p.locator('#chart-live').text_content()
        assert last.startswith(str(end + timedelta(days=int(offset == 1)))), last
        assert p.locator('#oracle-key').is_visible() == (offset == 1)
        assert ('update pending' in p.locator('#chart-disclosure').inner_text()) == (offset == 6)
        p.close()
    # A new perp price cannot create a new matched close. Weekend gaps, partial
    # sessions and expired quotes must not become daily ratio observations.
    for slug in ('cbrs', 'amd'):
        data = json.loads((Path(__file__).resolve().parents[1]/f'static/markets/data/{slug}.json').read_bytes())
        end = date.fromisoformat(data['perp'][-1]['d'])
        now = datetime.combine(end+timedelta(days=1),datetime.min.time(),tzinfo=timezone.utc)+timedelta(hours=15)
        p = browser.new_page(viewport={'width':375,'height':840})
        p.clock.set_fixed_time(now)
        p.add_init_script('window.WebSocket = undefined')
        def snapshot(r):
            if r.request.url.startswith(base+'/'):
                return r.continue_()
            if r.request.url == 'https://api.hyperliquid.xyz/info' and r.request.post_data_json.get('type') == 'candleSnapshot':
                req = r.request.post_data_json['req']
                assert req['interval']=='5m' and req['coin']==data['rawSymbol']
                t = req['startTime']
                bars = [dict(s=req['coin'], i='5m', t=t+offset, o='101', h='109', l='98', c='102')
                        for offset in (0,300000,300000,900000)]
                return r.fulfill(json=bars,headers={'Access-Control-Allow-Origin':'*'})
            return r.abort()
        p.route('**/*',snapshot)
        p.goto(base+'/markets/'+slug+'/')
        p.wait_for_selector('#ratio-chart-stage .ratio-line')
        p.evaluate("""window.dispatchEvent(new CustomEvent('markets:quote',
          {detail:{midPx:'9999',oraclePx:'9999'}}))""")
        p.locator('[data-range="MAX"]').click()
        dates = {r['d'] for r in data['spot'] if r['s']=='complete'}
        dates &= {r['d'] for r in data['perp'] if r['s']=='complete' and r['d']>=data['anchorDate']}
        path = p.locator('#ratio-chart-stage .ratio-line').get_attribute('d')
        assert path.count('L')+1 == len(dates)
        p.locator('#ratio-chart-stage').press('End')
        assert p.locator('#ratio-live').text_content().startswith(max(dates))
        p.locator('#today').click()
        p.wait_for_selector('#intraday-stage [data-bar]')
        assert p.locator('#intraday-stage [data-bar]').count()==3
        assert 'H $109.00' in p.locator('#intraday-readout').inner_text()
        assert p.locator('#history-chart').is_hidden()
        p.locator('[data-range="6M"]').click()
        assert p.locator('#history-chart').is_visible()
        if slug=='cbrs':
            assert p.locator('[data-comparison="xyz:SMH"]').count()==1
            assert p.locator('[data-comparison]').count()>=6
        p.close()
    browser.close()
print('Early search, missing history, fallback quotes, mobile width, stale status, matched ratios and candles passed')
