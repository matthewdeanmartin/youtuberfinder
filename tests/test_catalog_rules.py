"""Rules for who is listed, and how they are labelled."""
from __future__ import annotations

import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import pelicanconf
from pipeline import categorize, publish_candidates, removals, youtuber_store
from pipeline.language import detect_language
from pipeline.mastodon_discovery import canonical_peertube_url
from pipeline.youtube_feed import video_id_from_url

ROOT = Path(__file__).parent.parent
I18N = ROOT / "themes" / "simple-pages" / "static" / "i18n"


class CategoryTests(unittest.TestCase):
    def test_terms_match_whole_words(self) -> None:
        self.assertNotIn("art", categorize.classify_text("I host a party every start of the month")[2])


class VideoTests(unittest.TestCase):
    def test_shorts_have_a_video_id(self) -> None:
        self.assertEqual(video_id_from_url("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ")


class PeerTubeTests(unittest.TestCase):
    def test_lemmy_community_is_not_a_channel(self) -> None:
        self.assertIsNone(canonical_peertube_url("https://beehaw.org/c/space"))


class LanguageTests(unittest.TestCase):
    def test_other_scripts_are_recognised(self) -> None:
        self.assertEqual(detect_language({"name": "", "description": "ゲーム実況をしています。よろしくお願いします。"}), "ja")


class RemovalTests(unittest.TestCase):
    def test_removed_account_is_dropped_and_remembered(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "removed.json"
            creators = [{"id": "a", "mastodon_acct": "a@example.org"}, {"id": "b", "mastodon_acct": "b@example.org"}]
            with (
                mock.patch.object(removals, "REMOVED_PATH", path),
                mock.patch.object(removals, "CREATOR_PAGES", Path(folder)),
                mock.patch.object(youtuber_store, "load", return_value=creators),
                mock.patch.object(youtuber_store, "save") as save,
            ):
                self.assertEqual(removals.remove("@A@example.org"), 1)
                save.assert_called_once_with([creators[1]])
                self.assertTrue(removals.is_removed("a@example.org", removals.load()))
            self.assertNotIn("example", path.read_text(encoding="utf-8"))


class PublishGuardTests(unittest.TestCase):
    def test_empty_database_does_not_wipe_the_catalog(self) -> None:
        with (
            mock.patch.object(publish_candidates, "build_catalog", return_value=[]),
            mock.patch.object(publish_candidates.mastodon_discovery, "connect"),
            mock.patch.object(youtuber_store, "save") as save,
            mock.patch("sys.argv", ["publish"]),
        ):
            try:
                code = publish_candidates.main()
            except SystemExit as error:
                code = error.code
            self.assertTrue(code)
            save.assert_not_called()


class TranslationTests(unittest.TestCase):
    def test_every_language_has_the_same_texts_and_placeholders(self) -> None:
        english = json.loads((I18N / "en.json").read_text(encoding="utf-8"))
        self.assertEqual({path.stem for path in I18N.glob("*.json")}, {code for code, _ in pelicanconf.LANGUAGES})
        for path in I18N.glob("*.json"):
            texts = json.loads(path.read_text(encoding="utf-8"))
            self.assertEqual(texts.keys(), english.keys(), path.name)
            for key, text in texts.items():
                self.assertTrue(text.strip(), f"{path.name}: {key}")
                self.assertEqual(
                    sorted(re.findall(r"{\w+}", text)), sorted(re.findall(r"{\w+}", english[key])), f"{path.name}: {key}"
                )

    def test_english_in_scripts_matches_the_english_file(self) -> None:
        english = json.loads((I18N / "en.json").read_text(encoding="utf-8"))
        pattern = re.compile(r'"((?:auth|follow|list|lists|pager|creator|tool)\.\w+)",\s*"([^"]+)"')
        found = 0
        for path in (I18N.parent / "js").glob("*.js"):
            for key, text in pattern.findall(path.read_text(encoding="utf-8")):
                found += 1
                self.assertEqual(text, english.get(key), f"{path.name}: {key}")
        self.assertGreater(found, 20)


if __name__ == "__main__":
    unittest.main()
