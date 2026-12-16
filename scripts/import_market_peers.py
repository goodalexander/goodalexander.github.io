"""Export only tickers, names and relative weights from the Finance Hub peer set."""
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
hub = json.loads(Path(sys.argv[1]).read_bytes())
meta = json.loads(Path(sys.argv[2]).read_bytes())[0]
active = {a['name'] for a in meta['universe'] if not a.get('isDelisted')}
assets = json.loads((root/'static/markets/data/universe.json').read_bytes())['instruments']
out = {}
for item in assets:
    if item['category'] != 'Stocks':
        continue
    ticker = item['symbol']
    rows = [p for p in hub['targets'][ticker]['peers']
            if p['raw_symbol'] == 'xyz:'+p['ticker'] and p['raw_symbol'] in active]
    if not rows or len({p['ticker'] for p in rows}) != len(rows) or any(
            p['ticker'] == ticker or p['weight'] <= 0 for p in rows):
        raise ValueError('Invalid peers for '+ticker)
    total = sum(p['weight'] for p in rows)
    out[ticker] = [dict(symbol=p['ticker'], name=p['name'], weight=round(p['weight']/total, 8))
                   for p in sorted(rows, key=lambda p: -p['weight'])]
(root/'data/marketpeers.json').write_text(json.dumps(
    dict(asof=hub['generated_at'][:10], sets=out), ensure_ascii=False, indent=2)+'\n')
