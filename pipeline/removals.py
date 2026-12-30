"""Creators who asked not to be listed.

``data/removed_accounts.json`` holds SHA-256 hashes, not addresses. That keeps
the names out of plain sight, but it is not a secret: anyone who already has an
address in mind can hash it and check. The git history also still shows entries
that were once published.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from pipeline import youtuber_store

ROOT = Path(__file__).parent.parent
REMOVED_PATH = ROOT / "data" / "removed_accounts.json"
CREATOR_PAGES = ROOT / "content" / "pages" / "creator"


def fingerprint(acct: str) -> str:
    normalized = acct.strip().removeprefix("@").casefold()
    if normalized.count("@") != 1:
        raise ValueError(f"expected user@server, got {acct!r}")
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def load(path: Path | None = None) -> set[str]:
    path = path or REMOVED_PATH
    return set(json.loads(path.read_text(encoding="utf-8"))) if path.exists() else set()


def is_removed(acct: str, removed: set[str]) -> bool:
    return fingerprint(acct) in removed


def remove(acct: str) -> int:
    """Remember the request and drop the creator. Returns how many entries went."""
    removed = load() | {fingerprint(acct)}
    REMOVED_PATH.write_text(json.dumps(sorted(removed), indent=2) + "\n", encoding="utf-8")
    creators = youtuber_store.load()
    kept = [item for item in creators if not is_removed(item["mastodon_acct"], removed)]
    if len(kept) < len(creators):
        youtuber_store.save(kept)
    for item in creators:
        if is_removed(item["mastodon_acct"], removed):
            (CREATOR_PAGES / f"{item['id']}.md").unlink(missing_ok=True)
    return len(creators) - len(kept)


def main() -> int:
    parser = argparse.ArgumentParser(description="Remove a creator and never list them again.")
    parser.add_argument("acct", help="Mastodon address, user@server")
    args = parser.parse_args()
    print(f"Removed {remove(args.acct)} entry. Now run `just build`, commit and push.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
