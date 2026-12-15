"""Run against a locally served Hugo build with Playwright and Chromium installed."""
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
    assert not page.locator('#venues').evaluate('(el) => el.open')
    options = page.locator('.earnings-options-panel')
    if options.is_visible():
        assert not re.search(r'\b(?:bid|ask|offer|spread)s?\b', options.inner_text(), re.I)
        assert page.locator('.historical-table-scroll').evaluate('el => el.scrollWidth <= el.clientWidth')
        row = options.locator('[data-structure-index]').last
        row.press('Enter')
        assert row.get_attribute('aria-selected') == 'true'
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
    browser.close()
print('Early search, missing history, fallback quotes, mobile width and stale status passed')
