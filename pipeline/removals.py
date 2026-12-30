"""Accounts that are not to be listed: they asked, or the maintainer decided.

``data/removed_accounts.json`` holds SHA-256 hashes, not addresses. That keeps
the names out of plain sight, but it is not a secret: anyone who already has an
address in mind can hash it and check. The git history also still shows entries
that were once published.

Reasons go in ``data/decisions.local.json``, which git ignores. Never put one in a
tracked file or a commit message.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
from pathlib import Path

from pipeline import youtuber_store

ROOT = Path(__file__).parent.parent
REMOVED_PATH = ROOT / "data" / "removed_accounts.json"
OVERRIDES_PATH = ROOT / "data" / "category_overrides.json"
DECISIONS_PATH = ROOT / "data" / "decisions.local.json"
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


def record_decision(acct: str, decision: str, reason: str) -> None:
    """Note privately what was decided about an account and why."""
    decisions = json.loads(DECISIONS_PATH.read_text(encoding="utf-8")) if DECISIONS_PATH.exists() else {}
    decisions[acct.strip().removeprefix("@").casefold()] = {
        "decision": decision,
        "reason": reason,
        "date": datetime.date.today().isoformat(),
    }
    DECISIONS_PATH.write_text(
        json.dumps(decisions, indent=2, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8", newline="\n"
    )


def remove(acct: str) -> int:
    """Remember the decision and drop the creator. Returns how many entries went."""
    removed = load() | {fingerprint(acct)}
    REMOVED_PATH.write_text(json.dumps(sorted(removed), indent=2) + "\n", encoding="utf-8")
    creators = youtuber_store.load()
    kept = [item for item in creators if not is_removed(item["mastodon_acct"], removed)]
    if len(kept) < len(creators):
        youtuber_store.save(kept)
    overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
    kept_overrides = {key: value for key, value in overrides.items() if not is_removed(key, removed)}
    if len(kept_overrides) < len(overrides):
        OVERRIDES_PATH.write_text(
            json.dumps(kept_overrides, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n"
        )
    for item in creators:
        if is_removed(item["mastodon_acct"], removed):
            (CREATOR_PAGES / f"{item['id']}.md").unlink(missing_ok=True)
    return len(creators) - len(kept)


def main() -> int:
    parser = argparse.ArgumentParser(description="Remove a creator and never list them again.")
    parser.add_argument("acct", help="Mastodon address, user@server")
    parser.add_argument("--reason", default="", help="Why, for your own records. Stays on this machine.")
    args = parser.parse_args()
    count = remove(args.acct)
    record_decision(args.acct, "removed", args.reason)
    print(f"Removed {count} entry. Now run `just build`, commit and push.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
