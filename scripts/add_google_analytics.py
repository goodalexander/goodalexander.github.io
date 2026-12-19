"""Tag the final Pages artifact, including standalone HTML outside Hugo layouts."""

from pathlib import Path
import re
import sys

MEASUREMENT_ID = "G-3SMYYT9KHG"
TAG = f"""
<script async src="https://www.googletagmanager.com/gtag/js?id={MEASUREMENT_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag() {{ dataLayer.push(arguments); }}
  gtag('js', new Date());
  gtag('config', '{MEASUREMENT_ID}');
</script>
"""
HEAD = re.compile(r"<head\b[^>]*>", re.I)
REDIRECT = re.compile(r"""<meta\b[^>]*\bhttp-equiv\s*=\s*["']?refresh\b""", re.I)
GOOGLE_TAG = re.compile(
    r"""googletagmanager\.com/|google-analytics\.com/analytics\.js|\bgtag\s*\(\s*['"]config['"]""",
    re.I,
)


def tag_page(html: str, path: Path) -> str:
    # Hugo aliases should count only at the destination.
    if REDIRECT.search(html):
        return html
    head = HEAD.search(html)
    if not head:
        raise ValueError(f"{path}: missing HTML head")
    # Running this step twice is safe. Stop if another integration appears.
    if GOOGLE_TAG.search(html.replace(TAG, "", 1)):
        raise ValueError(f"{path}: unexpected Google tag, check for duplicate tracking")
    if TAG in html:
        return html
    return html[:head.end()] + TAG + html[head.end():]


def main(root: Path) -> None:
    if not (root / "index.html").is_file():
        raise SystemExit(f"Missing homepage in {root}")
    tagged = redirects = 0
    for path in root.rglob("*.html"):
        # Keep third-party scripts out of the wallet and one-time key display.
        if path == root / "api/research/index.html":
            if GOOGLE_TAG.search(path.read_text()):
                raise ValueError("Unexpected analytics in the wallet portal")
            continue
        original = path.read_bytes().decode("utf-8")
        result = tag_page(original, path)
        if result != original:
            path.write_bytes(result.encode("utf-8"))
        if TAG in result:
            tagged += 1
        else:
            redirects += 1
    print(f"{MEASUREMENT_ID}: {tagged} tagged pages, {redirects} redirects skipped")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
