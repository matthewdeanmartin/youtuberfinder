import json
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from pipeline import categorize

AUTHOR = 'YouTubers on Mastodon'
SITENAME = 'YouTubers on Mastodon'
SITEURL = ''
GENERATED_DATE = datetime.now().strftime('%Y-%m-%d')
BUILD_ID = datetime.now().strftime('%Y%m%d%H%M%S')

PATH = 'content'

TIMEZONE = 'UTC'

DEFAULT_LANG = 'en'

# Feed generation is usually not needed for static listings
FEED_ALL_ATOM = None
CATEGORY_FEED_ATOM = None
TRANSLATION_FEED_ATOM = None
AUTHOR_FEED_ATOM = None
AUTHOR_FEED_RSS = None

LINKS = ()
SOCIAL = ()

DEFAULT_PAGINATION = 20

# English texts for the templates. i18n.js translates them in the browser.
_THEME = Path(__file__).parent / 'themes' / 'simple-pages'
STRINGS = json.loads((_THEME / 'static' / 'i18n' / 'en.json').read_text(encoding='utf-8'))

# To add a language: add its JSON file to static/i18n and a line here.
LANGUAGES = [
    ('en', 'English'),
    ('es', 'Español'),
    ('fr', 'Français'),
    ('de', 'Deutsch'),
    ('pt', 'Português'),
    ('ja', '日本語'),
    ('zh', '中文'),
    ('ru', 'Русский'),
    ('ar', 'العربية'),
]

# Main menu: page slug, path, text.
NAVIGATION = [
    ('home', '', 'nav.home'),
    ('youtubers', 'youtubers/', 'nav.creators'),
    ('collections', 'collections/', 'nav.collections'),
    ('mastodon-follow', 'mastodon-follow/', 'nav.follow'),
    ('bulk-follow', 'bulk-follow/', 'nav.lists'),
    ('bots', 'bots/', 'nav.bots'),
    ('about', 'about/', 'nav.about'),
]

TOPICS = categorize.CATEGORY_SORTORDER

DISPLAY_PAGES_ON_MENU = True
DISPLAY_CATEGORIES_ON_MENU = False

THEME = 'themes/simple-pages'

PAGE_URL = '{slug}/'
PAGE_SAVE_AS = '{slug}/index.html'
ARTICLE_URL = 'reviews/{slug}/'
ARTICLE_SAVE_AS = 'reviews/{slug}/index.html'

DIRECT_TEMPLATES = ['sitemap']
SITEMAP_SAVE_AS = 'sitemap.xml'
ARCHIVES_SAVE_AS = ''
AUTHOR_SAVE_AS = ''
AUTHORS_SAVE_AS = ''
CATEGORY_SAVE_AS = ''
CATEGORIES_SAVE_AS = ''
TAG_SAVE_AS = ''
TAGS_SAVE_AS = ''
