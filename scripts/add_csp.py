"""Add a Content-Security-Policy meta tag to every built page.

Runs last, after Pelican and copy_static.py. GitHub Pages cannot send custom
headers, so the policy goes in the HTML. Inline scripts are allowed by hash,
computed per page here, so editing or regenerating one needs no manual step.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from generate_pages import BULK_FOLLOW_SCRIPT, FOLLOW_TOOL_PATH

INLINE_SCRIPT = re.compile(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", re.DOTALL | re.IGNORECASE)
EXISTING = re.compile(r'\n?[ \t]*<meta http-equiv="Content-Security-Policy"[^>]*>', re.IGNORECASE)
CHARSET = re.compile(r"<meta charset=[^>]*>", re.IGNORECASE)


def policy(html: str) -> str:
    """Build the policy for one page."""
    # Browsers normalize newlines to LF before hashing; read_text() already did.
    hashes = sorted(
        "'sha256-" + base64.b64encode(hashlib.sha256(body.encode("utf-8")).digest()).decode("ascii") + "'"
        for body in set(INLINE_SCRIPT.findall(html))
    )
    return "; ".join(
        [
            "default-src 'self'",
            " ".join(["script-src 'self'", *hashes]),
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "font-src 'self' https://fonts.gstatic.com",
            # Avatars and API calls go to whichever Mastodon server the visitor uses.
            "img-src 'self' data: https:",
            "connect-src 'self' https:",
            "frame-src https://www.youtube-nocookie.com",
            "object-src 'none'",
            "base-uri 'none'",
            "form-action 'none'",
        ]
    )


def add_csp(html: str) -> str:
    """Return the page with one up-to-date CSP tag right after its charset."""
    html = EXISTING.sub("", html)
    tag = f'\n    <meta http-equiv="Content-Security-Policy" content="{policy(html)}" />'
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
    # Only approved template code may receive a hash. Reject unexpected
    # inline scripts from generated content instead of blessing them.
    bulk, = INLINE_SCRIPT.findall(BULK_FOLLOW_SCRIPT)
    follow, = INLINE_SCRIPT.findall(FOLLOW_TOOL_PATH.read_text(encoding="utf-8"))
    for page in pages:
        html = page.read_text(encoding="utf-8")
        expected = follow if page.relative_to(args.site_dir).as_posix() == "mastodon-follow/index.html" else bulk
        if any(body != expected for body in INLINE_SCRIPT.findall(html)):
            raise ValueError(f"Unexpected inline script in {page}")
        page.write_text(add_csp(html), encoding="utf-8")
    print(f"CSP added to {len(pages)} pages.")


if __name__ == "__main__":
    main()
