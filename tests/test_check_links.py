from __future__ import annotations

import unittest
from pathlib import Path

from scripts.check_links import Link, check_local_link


class PrefixTests(unittest.TestCase):
    def test_root_link_outside_the_site_is_broken(self) -> None:
        # /mastodon-follow/ exists in output/, but is a 404 on GitHub Pages.
        site = Path("output").resolve()
        link = Link(site / "index.html", "a", "href", "/mastodon-follow/")
        self.assertIn("outside the site", check_local_link(site, {}, link, "/youtuberfinder") or "")


if __name__ == "__main__":
    unittest.main()
