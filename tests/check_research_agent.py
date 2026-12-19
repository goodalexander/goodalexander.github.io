"""Check a built Pages directory or the public agent tab without using a wallet."""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]) if len(sys.argv) > 1 else None
site = 'https://goodalexander.com'
url = site + '/api/research/'
out = os.getenv('RESEARCH_SCREENSHOTS')


def local(route):
    relative = route.request.url.removeprefix(site + '/').split('?')[0]
    if relative.endswith('/'):
        relative += 'index.html'
    route.fulfill(path=root / relative)


with sync_playwright() as pw:
    browser = pw.chromium.launch(args=['--no-sandbox'])
    for width in (1280, 390):
        page = browser.new_page(
            viewport={'width': width, 'height': 900},
            permissions=['clipboard-read', 'clipboard-write'],
        )
        page.set_default_timeout(10000)
        errors = []
        page.on('pageerror', lambda err: errors.append(str(err)))
        if root:
            page.route(site + '/**', local)
            page.route('https://research.goodalexander.com:18443/**', lambda r: r.fulfill(
                json={'networks': {}}, headers={'Access-Control-Allow-Origin': site}))
        page.goto(url, wait_until='domcontentloaded')
        page.wait_for_selector('#connect:enabled')
        assert page.is_visible('#wallet-panel') and not page.is_visible('#agent-panel')
        page.locator('#token').evaluate("e => e.textContent = 'gar_fake_private_value'")
        page.get_by_role('tab', name='Use with an agent').click()
        assert page.url == url + '#agent'
        page.click('#copy-agent')
        page.wait_for_selector('#copy-status:has-text("Copied")')
        prompt = page.evaluate('navigator.clipboard.readText()')
        assert prompt == page.input_value('#agent-prompt')
        assert all(s in prompt for s in ('GA_KEY', url + 'agent.txt', '$0.15', 'idempotency'))
        assert 'gar_' not in prompt
        assert page.evaluate('document.body.scrollWidth <= innerWidth')
        if out:
            page.screenshot(path=str(Path(out) / f'agent-{width}.png'), full_page=True)
        page.locator('#agent-tab').press('ArrowLeft')
        assert page.is_visible('#wallet-panel')
        page.locator('#wallet-tab').press('End')
        assert page.is_visible('#agent-panel')
        page.reload(wait_until='domcontentloaded')
        page.wait_for_selector('#copy-agent')
        assert page.is_hidden('#wallet-panel')
        page.evaluate("Object.defineProperty(navigator, 'clipboard', {value: undefined})")
        page.click('#copy-agent')
        page.wait_for_selector('#copy-status:has-text("Text selected")')
        assert page.locator('#agent-prompt').evaluate(
            'e => e.selectionStart === 0 && e.selectionEnd === e.value.length')
        page.click('#get-key')
        assert page.is_visible('#wallet-panel')
        page.get_by_text('Copy instructions for your agent').click()
        page.wait_for_selector('#agent-panel')
        assert not errors, errors
        page.get_by_text('Read the agent guide').click()
        page.wait_for_url(url + 'agent.txt')
        assert 'GET /jobs/{job_id}/result' in page.inner_text('body')
        print(f'PASS {width}px, wallet, clipboard, fallback, deep link and guide')
        page.close()
    browser.close()
