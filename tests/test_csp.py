import base64
import hashlib
import unittest

from scripts.add_csp import add_csp

PAGE = '<head><meta charset="utf-8" /></head><script src="a.js"></script><script>\nhi()\n</script>'


class CspTests(unittest.TestCase):
    def test_inline_script_is_allowed_by_hash(self):
        digest = base64.b64encode(hashlib.sha256(b"\nhi()\n").digest()).decode()
        self.assertIn(f"script-src 'self' 'sha256-{digest}';", add_csp(PAGE))

    def test_running_twice_changes_nothing(self):
        self.assertEqual(add_csp(add_csp(PAGE)), add_csp(PAGE))

    def test_page_without_charset_is_an_error(self):
        with self.assertRaises(ValueError):
            add_csp("<head></head>")


if __name__ == "__main__":
    unittest.main()
