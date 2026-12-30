import unittest

from scripts.add_csp import add_csp

PAGE = '<head><meta charset="utf-8" /></head><script src="a.js"></script>'


class CspTests(unittest.TestCase):
    def test_only_the_sites_own_scripts_may_run(self):
        self.assertIn("default-src 'self';", add_csp(PAGE))
        self.assertNotIn("unsafe-inline", add_csp(PAGE))

    def test_inline_script_is_an_error(self):
        with self.assertRaises(ValueError):
            add_csp(PAGE + "<script>hi()</script>")

    def test_running_twice_changes_nothing(self):
        self.assertEqual(add_csp(add_csp(PAGE)), add_csp(PAGE))

    def test_page_without_charset_is_an_error(self):
        with self.assertRaises(ValueError):
            add_csp("<head></head>")


if __name__ == "__main__":
    unittest.main()
