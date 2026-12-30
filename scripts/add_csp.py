"""Add a Content-Security-Policy meta tag to every built page.

Runs last, after Pelican. GitHub Pages cannot send custom headers, so the
policy goes in the HTML. The site has no inline scripts or styles; one that
turns up in generated content is an error.
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

INLINE_SCRIPT = re.compile(r"<script(?![^>]*\bsrc=)", re.IGNORECASE)
POLICY = "; ".join(
    [
        "default-src 'self'",
        # Avatars and API calls go to whichever Mastodon server the visitor uses.
        "img-src 'self' data: https:",
        "connect-src 'self' https:",
        "frame-src https://www.youtube-nocookie.com",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
    ]
)
EXISTING = re.compile(r'\n?[ \t]*<meta http-equiv="Content-Security-Policy"[^>]*>', re.IGNORECASE)
CHARSET = re.compile(r"<meta charset=[^>]*>", re.IGNORECASE)


def add_csp(html: str) -> str:
    """Return the page with one up-to-date CSP tag right after its charset."""
    if INLINE_SCRIPT.search(html):
        raise ValueError("unexpected inline script")
    html = EXISTING.sub("", html)
    tag = f'\n    <meta http-equiv="Content-Security-Policy" content="{POLICY}" />'
    result, count = CHARSET.subn(lambda match: match.group(0) + tag, html, count=1)
    if not count:
        raise ValueError("no <meta charset> to put the CSP after")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site-dir", default="output", type=Path)
    args = parser.parse_args()

    pages = sorted(args.site_dir.rglob("*.html"))
    if not pages:
        raise SystemExit(f"No HTML files in {args.site_dir}; build the site first.")
    for page in pages:
        try:
            page.write_text(add_csp(page.read_text(encoding="utf-8")), encoding="utf-8")
        except ValueError as error:
            raise SystemExit(f"{page}: {error}") from error
    print(f"CSP added to {len(pages)} pages.")


if __name__ == "__main__":
    main()
