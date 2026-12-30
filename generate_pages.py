"""Generate the public directory pages from data/youtubers.json.

Every sentence comes from themes/simple-pages/static/i18n/en.json. ``tag()``
writes the English text and marks it with its key, and i18n.js swaps in the
visitor's language in the browser.
"""
from __future__ import annotations

import argparse
from collections import Counter
import html
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from pipeline import categorize, youtuber_store, youtube_feed

# Toggled off by --no-feeds (and during --dry-run) so page generation can run
# fully offline. Populated as creators are fetched so a creator appearing on
# multiple pages is only fetched once per build.
FETCH_FEEDS = True
_FEED_CACHE: dict[str, list] = {}

ROOT = Path(__file__).parent
PAGES_DIR = ROOT / "content" / "pages"
ARTICLES_DIR = ROOT / "content" / "articles"
COLLECTIONS_PATH = ROOT / "data" / "mastodon_collections.json"
STRINGS: dict[str, str] = json.loads(
    (ROOT / "themes" / "simple-pages" / "static" / "i18n" / "en.json").read_text(encoding="utf-8")
)
REPOSITORY = "https://github.com/matthewdeanmartin/youtuberfinder"
ACCOUNT_URL = "https://mastodon.social/@youtuberfinder"

PAGES_DIR.mkdir(parents=True, exist_ok=True)
ARTICLES_DIR.mkdir(parents=True, exist_ok=True)

CATEGORY_LABELS = categorize.CATEGORY_LABELS
CATEGORY_SORTORDER = categorize.CATEGORY_SORTORDER
ACCOUNT_TYPE_KEYS = {
    "native": "type.native",
    "rss-feed": "type.feed",
    "channel-feed": "type.feed",
    "bridge": "type.bridge",
    "bot": "type.bot",
}

# Account types that are unattended automation. They are collected on the
# dedicated bots page (grouped by topic) rather than cluttering the topic
# pages. Bridges are excluded because they are usually real people relayed
# via a fedibridge instance.
BOT_ACCOUNT_TYPES = {"rss-feed", "channel-feed", "bot"}

# How many entries a list shows at once, and the most accounts one click may
# follow, copy or download. follow-page.js and bulk-follow.js use the same 50.
PAGE_SIZE = 25
BATCH_SIZE = 50

# Mean YouTube subscriber and Mastodon follower counts across all creators that
# have the respective metric. Populated once by compute_popularity_baselines()
# at the start of main() so the popularity score is computed against the whole
# directory, not just the creators on a single page. Defaults keep scoring
# defined (score 0) before baselines are computed, e.g. in unit tests.
_AVG_SUBSCRIBERS = 1.0
_AVG_FOLLOWERS = 1.0


def compute_popularity_baselines(youtubers: list[dict]) -> None:
    """Compute and store the mean subscriber/follower counts for scoring."""
    global _AVG_SUBSCRIBERS, _AVG_FOLLOWERS
    subs = [c["subscriber_count"] for c in youtubers if isinstance(c.get("subscriber_count"), int)]
    folls = [c["followers"] for c in youtubers if isinstance(c.get("followers"), int) and c["followers"] > 0]
    if subs:
        _AVG_SUBSCRIBERS = sum(subs) / len(subs)
    if folls:
        _AVG_FOLLOWERS = sum(folls) / len(folls)


def popularity_score(creator: dict) -> float:
    """Combined popularity score for default sorting.

    Implements ``(subs / avg_subs) * (followers / avg_followers)`` — a creator
    weighted both by YouTube reach and Mastodon reach, each normalised to the
    directory average so the two scales combine fairly. A creator missing either
    metric scores 0 and sorts to the bottom (we cannot rank it on this basis).
    """
    subs = creator.get("subscriber_count")
    folls = creator.get("followers")
    if not isinstance(subs, int) or not isinstance(folls, int) or folls <= 0:
        return 0.0
    return (subs / _AVG_SUBSCRIBERS) * (folls / _AVG_FOLLOWERS)


def _attr(value: object) -> str:
    return html.escape(str(value), quote=True)


def tag(key: str, element: str = "span", css: str = "", **variables: object) -> str:
    """A translatable element holding the English text for ``key``."""
    classes = f' class="{css}"' if css else ""
    data = f' data-i18n-vars="{_attr(json.dumps(variables, ensure_ascii=False))}"' if variables else ""
    text = html.escape(STRINGS[key].format(**variables))
    return f'<{element}{classes} data-i18n="{key}"{data}>{text}</{element}>'


def _external(url: str, content: str, css: str = "") -> str:
    classes = f' class="{css}"' if css else ""
    return f'<a{classes} href="{_attr(url)}" target="_blank" rel="noopener noreferrer">{content}</a>'


def _name(creator: dict) -> str:
    """The name, tagged if the account calls itself 18+."""
    return html.escape(creator["name"]) + (' <span class="usa-tag">18+</span>' if creator.get("adult") else "")


def _number(value: int) -> str:
    return f'<span data-number="{value}">{value:,}</span>'


def _acct(creator: dict) -> str:
    """The creator's address. It can differ from the profile URL's host, as in
    @simon@simonwillison.net at https://fedi.simonwillison.net/@simon."""
    if creator.get("mastodon_acct"):
        return creator["mastodon_acct"]
    host, _, username = creator["mastodon_url"].removeprefix("https://").partition("/@")
    return f"{username}@{host}"


def _creator_page_url(creator: dict) -> str:
    """Pelican intrasite link to a creator's profile page.

    ``{filename}`` is resolved by Pelican's link processing (it scans href/src
    in raw HTML too), so the link works under any SITEURL, including the
    GitHub Pages subpath in production, without hardcoding a base.
    """
    return f"{{filename}}creator/{_attr(creator['id'])}.md"


def _languages(creator: dict) -> list[str]:
    """The profile's language and the videos', which often differ: many German
    channels have an English profile."""
    return list(dict.fromkeys([creator.get("language") or "en", creator.get("video_language") or creator.get("language") or "en"]))


def _natives(youtubers: list[dict]) -> list[dict]:
    return [item for item in youtubers if item.get("account_type") == "native"]


def _by_score(youtubers: list[dict]) -> list[dict]:
    return sorted(youtubers, key=lambda item: (-popularity_score(item), item.get("name", "").casefold()))


def load_collection_config() -> dict:
    if not COLLECTIONS_PATH.exists():
        return {"collections": []}
    return json.loads(COLLECTIONS_PATH.read_text(encoding="utf-8"))


def sync_reviews(youtubers: list[dict]) -> tuple[list[dict], int]:
    updated = 0
    for creator in youtubers:
        slug = creator.get("review_slug") or creator.get("id")
        if (ARTICLES_DIR / f"{slug}.md").exists() and not creator.get("reviewed"):
            creator["reviewed"] = True
            creator["review_slug"] = slug
            updated += 1
    return youtubers, updated


# Mastodon serialises profile links across <span class="invisible"> elements,
# e.g. "https://www." + "example.com". Our plain-text extraction joins those
# spans with a space, leaving artifacts like "https://www. example.com" or
# "https:// example.com" in the stored description. Stitch that single space
# back so the URL is whole before we linkify. Only the space immediately after
# the scheme / "www." boundary is repaired — ordinary prose spaces are left
# alone.
_URL_SPLIT_RE = re.compile(r"(https?://(?:www\.)?)\s+(?=[^\s<>\"'])", re.IGNORECASE)

# Bare http(s) URLs in a creator blurb. Trailing punctuation that is usually
# sentence/parenthesis grammar rather than part of the link is excluded.
_URL_IN_TEXT_RE = re.compile(r"https?://[^\s<>\"']+[^\s<>\"'.,;:!?)\]]")


def _linkify(text: str) -> str:
    """HTML-escape ``text`` and turn any bare http(s) URL into a link that opens
    in a new tab."""
    repaired = _URL_SPLIT_RE.sub(r"\1", text or "")
    parts = []
    position = 0
    for match in _URL_IN_TEXT_RE.finditer(repaired):
        parts.append(html.escape(repaired[position : match.start()]))
        parts.append(_external(match.group(0), html.escape(match.group(0))))
        position = match.end()
    parts.append(html.escape(repaired[position:]))
    return "".join(parts)


def creator_videos(creator: dict, limit: int = 5) -> list:
    """Fetch (and memoize) recent uploads for a creator's YouTube channel.

    Returns [] when feeds are disabled or the feed can't be fetched, so callers
    never have to special-case failure.
    """
    if not FETCH_FEEDS or creator.get("platform", "youtube") != "youtube":
        return []
    url = creator.get("primary_url") or creator.get("youtube_url")
    if not url:
        return []
    if url not in _FEED_CACHE:
        _FEED_CACHE[url] = youtube_feed.recent_videos(url, limit, creator.get("youtube_channel_id"))
    return _FEED_CACHE[url]


def _lite_embed_html(video) -> str:
    """Render one video as a thumbnail with a play button that only loads the
    heavy YouTube iframe on click (wired by creator-profile.js). Falls back to a
    plain link when the video id can't be determined."""
    title = html.escape(video.title)
    date = _attr(video.published)
    details = _external(video.url, title) + (f'<time datetime="{date}">{date}</time>' if date else "")
    if not video.video_id:
        return f'<li class="video-link">{details}</li>'
    vid = _attr(video.video_id)
    # mqdefault is light (320x180) and exists for every video, unlike maxres.
    return (
        f'<li><button type="button" data-video-id="{vid}" data-video-title="{_attr(video.title)}">'
        f'<img src="https://i.ytimg.com/vi/{vid}/mqdefault.jpg" alt="{_attr(video.title)}" loading="lazy" '
        'width="320" height="180" /><span aria-hidden="true">&#9654;</span></button>'
        f"{details}</li>"
    )


def _follow_button(creator: dict) -> str:
    if creator.get("account_type") != "native":
        return ""
    return (
        f'<p class="follow-line"><button type="button" class="usa-button" data-follow="{_attr(_acct(creator))}" '
        f'data-i18n="follow.button" hidden>{STRINGS["follow.button"]}</button></p>'
    )


def _item_attributes(creator: dict) -> str:
    """What listing.js needs to filter and sort. Missing counts sort last."""
    followers = creator.get("followers")
    subscribers = creator.get("subscriber_count")
    return (
        f'data-item data-lang="{" ".join(_languages(creator))}" '
        f'data-name="{_attr(creator.get("name", "").casefold())}" '
        f'data-score="{popularity_score(creator):.6g}" '
        f'data-followers="{followers if isinstance(followers, int) else -1}" '
        f'data-subscribers="{subscribers if isinstance(subscribers, int) else -1}"'
    )


def _creator_li(creator: dict, recent_videos: list | None = None) -> str:
    """Render one directory entry. The creator's own page has the other videos."""
    language = _attr(creator.get("language") or "en")
    latest = ""
    if recent_videos:
        video = recent_videos[0]
        latest = (
            f'<p class="usa-collection__description">{tag("creator.latest")} '
            f"{_external(video.url, html.escape(video.title))} "
            f'<time datetime="{_attr(video.published)}">{html.escape(video.published)}</time></p>'
        )
    description = _linkify(creator.get("description") or "")
    return (
        f'<li class="usa-collection__item" {_item_attributes(creator)}><div class="usa-collection__body">'
        f'<h3 class="usa-collection__heading"><a class="usa-link" href="{_creator_page_url(creator)}">'
        f"{_name(creator)}</a></h3>"
        + (f'<p class="usa-collection__description" lang="{language}">{description}</p>' if description else "")
        + latest
        + '<ul class="usa-collection__meta">'
        f'<li class="usa-collection__meta-item">{_external(creator["mastodon_url"], "@" + html.escape(_acct(creator)))}</li>'
        f'<li class="usa-collection__meta-item">'
        f'{_external(creator.get("primary_url") or creator["youtube_url"], tag("creator.channel"))}</li></ul>'
        f"{_follow_button(creator)}</div></li>"
    )


def _listing(body: str, *, page_size: int, sorts: bool = True) -> str:
    """Wrap a list in the search, language, sort and page controls.

    The controls need listing.js, so they start hidden. Without JavaScript the
    page simply shows the whole list. ``body`` holds one ``data-items`` element.
    """
    sort_buttons = ""
    if sorts:
        buttons = "".join(
            f'<button type="button" class="usa-button usa-button--outline" data-sort="{mode}" '
            f'data-i18n="sort.{mode}">{html.escape(STRINGS[f"sort.{mode}"])}</button>'
            for mode in ("score", "subscribers", "followers", "alpha", "shuffle")
        )
        sort_buttons = (
            f'<div class="row sorts" role="group" aria-label="{STRINGS["list.sort"]}" '
            f'data-i18n-aria-label="list.sort">{buttons}</div>'
        )
    return (
        f'<div class="listing" data-listing data-page-size="{page_size}" tabindex="-1">'
        '<div class="toolbar" data-controls hidden><div class="row fields">'
        f'<div><label class="usa-label" for="list-search" data-i18n="list.search">{STRINGS["list.search"]}</label>'
        '<input class="usa-input" id="list-search" type="search" autocomplete="off" /></div>'
        f'<div><label class="usa-label" for="list-language" data-i18n="list.language">'
        f'{html.escape(STRINGS["list.language"])}</label>'
        '<select class="usa-select" id="list-language">'
        f'<option value="" data-i18n="list.all_languages">{STRINGS["list.all_languages"]}</option></select></div>'
        f"</div>{sort_buttons}</div>"
        f'{SCOPE_NOTE}<p data-count role="status"></p>'
        f"{body}"
        '<nav class="usa-pagination" data-pager hidden '
        f'aria-label="{STRINGS["pager.label"]}" data-i18n-aria-label="pager.label"></nav></div>'
    )


# Says which language the page is narrowed to (see creators.js). One per page.
SCOPE_NOTE = '<p class="scope" data-scope role="status" hidden></p>'


def _collection_list(items: list[str]) -> str:
    return '<ul class="usa-collection" data-items>\n' + "\n".join(items) + "\n</ul>"


def _bulk_follow_block(youtubers: list[dict], scope: str, heading: str = "") -> str:
    """Handles to copy or import, BATCH_SIZE at a time (see bulk-follow.js)."""
    handles = [(f"@{_acct(item)}", " ".join(_languages(item))) for item in _by_score(_natives(youtubers))]
    if not handles:
        return ""
    first = [handle for handle, _ in handles[:BATCH_SIZE]]
    return (
        f'<section data-bulk="{_attr(scope)}" data-handles="{_attr(json.dumps(handles))}">'
        f"{heading}{tag('lists.intro', 'p')}"
        '<label class="usa-label" for="handles" data-range '
        f'data-i18n="lists.range" data-i18n-vars="{_attr(json.dumps({"from": 1, "to": len(first), "total": len(handles)}))}">'
        f"{html.escape(STRINGS['lists.range'].format(**{'from': 1, 'to': len(first), 'total': len(handles)}))}</label>"
        f'<textarea class="usa-textarea handles" id="handles" readonly spellcheck="false">{html.escape(chr(10).join(first))}</textarea>'
        '<p class="row" data-buttons hidden>'
        f'<button type="button" class="usa-button" data-copy data-i18n="lists.copy">{STRINGS["lists.copy"]}</button>'
        f'<button type="button" class="usa-button usa-button--outline" data-download data-i18n="lists.download">{STRINGS["lists.download"]}</button>'
        f'<button type="button" class="usa-button usa-button--outline" data-next data-i18n="lists.next">{STRINGS["lists.next"]}</button>'
        f"</p>{tag('lists.import', 'p')}</section>"
    )


def _page(title: str, slug: str, body: str, *, key: str = "", topics: bool = False, summary: str = "", **metadata) -> str:
    """Pelican source for one page: metadata, a blank line, raw HTML."""
    lines = {
        "Title": title,
        "Date": "2026-06-20",
        "Slug": slug,
        "Summary": summary or title,
        **({"I18n": key} if key else {}),
        **({"Topics": "yes"} if topics else {}),
        **metadata,
    }
    return "".join(f"{name}: {value}\n" for name, value in lines.items()) + f"\n<div>\n{body}\n</div>\n"


def generate_home_page(youtubers: list[dict]) -> str:
    languages: dict[str, Counter] = {slug: Counter() for slug in CATEGORY_SORTORDER}
    totals: Counter = Counter()
    for item in _natives(youtubers):
        totals[item.get("category", "other")] += 1
        languages[item.get("category", "other")].update(_languages(item))
    cards = "".join(
        f'<li data-counts="{_attr(json.dumps(counts))}">'
        f'<h3><a class="usa-link" href="{{filename}}{slug}.md">{tag(f"cat.{slug}")}</a></h3>'
        f"{tag('list.count', n=totals[slug])}</li>"
        for slug, counts in languages.items()
        if counts
    )
    body = (
        f"{tag('home.intro', 'p', 'usa-intro', n=len(youtubers))}"
        f"{tag('home.topics', 'h2')}{SCOPE_NOTE}<ul class=\"topic-cards\">{cards}</ul>"
        f"{tag('home.follow', 'h2')}{tag('home.follow_text', 'p')}"
        '<p class="row">'
        f'<a class="usa-button" href="{{filename}}mastodon-follow.md">{tag("nav.follow")}</a>'
        f'<a class="usa-button usa-button--outline" href="{{filename}}collections.md">{tag("nav.collections")}</a></p>'
    )
    return _page(STRINGS["home.title"], "home", body, key="home.title", save_as="index.html", url="",
                 summary=STRINGS["site.tagline"])


def generate_about_page() -> str:
    body = "".join(
        tag(f"about.{part}", "h2") + tag(f"about.{part}_text", "p") for part in ("why", "rule", "language", "remove")
    )
    body += (
        '<ul class="usa-list">'
        f'<li><a class="usa-link" rel="me" href="{ACCOUNT_URL}">@youtuberfinder@mastodon.social</a></li>'
        f'<li><a class="usa-link" href="{REPOSITORY}">{tag("about.source")}</a></li></ul>'
    )
    return _page("About", "about", body, key="nav.about", summary=STRINGS["about.why_text"])


def generate_youtubers_page(youtubers: list[dict]) -> str:
    rows = []
    for creator in _by_score(youtubers):
        followers = creator.get("followers")
        category = creator.get("category", "other")
        kind = ACCOUNT_TYPE_KEYS.get(creator.get("account_type", "native"), "type.native")
        rows.append(
            f'<tr {_item_attributes(creator)}><th scope="row"><a class="usa-link" href="{_creator_page_url(creator)}">'
            f"{_name(creator)}</a></th>"
            f"<td>{tag(f'cat.{category}')}</td><td>{tag(kind)}</td>"
            f"<td>{_number(followers) if isinstance(followers, int) else ''}</td>"
            f"<td>{_external(creator['mastodon_url'], '@' + html.escape(_acct(creator)))}</td></tr>"
        )
    heads = "".join(
        f'<th scope="col">{tag(key)}</th>'
        for key in ("table.creator", "table.topic", "table.type", "creator.followers")
    )
    table = (
        '<div class="scroll"><table class="usa-table usa-table--borderless"><thead><tr>'
        f'{heads}<th scope="col">Mastodon</th></tr></thead><tbody data-items>\n' + "\n".join(rows) + "\n</tbody></table></div>"
    )
    native = len(_natives(youtubers))
    intro = tag("creators.intro", "p", n=len(youtubers), native=native, other=len(youtubers) - native)
    return _page(STRINGS["nav.creators"], "youtubers", intro + _listing(table, page_size=BATCH_SIZE),
                 key="nav.creators", topics=True, summary="YouTube creators and channel feeds on Mastodon.")


def generate_category_page(category: str, youtubers: list[dict]) -> str:
    # Bot/feed accounts are surfaced on their own page (see generate_bots_page),
    # so topic pages only carry native accounts and human-operated bridges.
    items = [
        item for item in youtubers
        if item.get("category") == category and item.get("account_type") not in BOT_ACCOUNT_TYPES
    ]
    native = _by_score(_natives(items))
    bridged = [item for item in items if item.get("account_type") != "native"]

    parts = []
    collection = next((c for c in load_collection_config()["collections"] if c.get("category") == category), None)
    if collection and collection.get("url"):
        parts.append(
            '<div class="usa-alert usa-alert--info usa-alert--slim"><div class="usa-alert__body">'
            f'<p class="usa-alert__text">{tag("topic.starter")} '
            f'<a class="usa-link" href="{_attr(collection["url"])}">{tag("collections.open")}</a></p></div></div>'
        )
    parts.append(tag("topic.accounts", "h2"))
    parts.append(_listing(_collection_list([_creator_li(c, creator_videos(c)) for c in native]), page_size=PAGE_SIZE))
    if bridged:
        entries = _collection_list([_creator_li(c, creator_videos(c)) for c in _by_score(bridged)])
        parts.append(f"<section data-group>{tag('topic.bridged', 'h2')}{entries}</section>")
    parts.append(_bulk_follow_block(native, category, tag("nav.lists", "h2")))
    label = CATEGORY_LABELS[category]
    return _page(label, category, "\n".join(parts), key=f"cat.{category}", topics=True,
                 summary=f"{label}: YouTube creators on Mastodon.")


def generate_collections_page(youtubers: list[dict]) -> str:
    counts = Counter(item.get("category") for item in _natives(youtubers))
    cards = []
    for item in load_collection_config()["collections"]:
        category = item["category"]
        link = (
            f'<a class="usa-button" href="{_attr(item["url"])}">{tag("collections.open")}</a>'
            if item.get("url")
            else tag("collections.pending")
        )
        cards.append(
            f"<li><h3>{tag(f'cat.{category}')}</h3><p>{link}</p>"
            f'<p><a class="usa-link" href="{{filename}}{_attr(category)}.md">'
            f"{tag('collections.browse', n=counts[category])}</a></p></li>"
        )
    body = (
        f"{tag('collections.intro', 'p')}{tag('nav.topics', 'h2')}"
        f'<ul class="topic-cards">{"".join(cards)}</ul>'
    )
    return _page(STRINGS["nav.collections"], "collections", body, key="nav.collections",
                 summary=STRINGS["collections.intro"])


def generate_creator_page(creator: dict, videos: list | None = None) -> str:
    """Generate a per-creator profile page at /creator/{id}/.

    The page is static and crawlable. ``data-creator-live`` lets
    creator-profile.js add recent Mastodon posts when the visitor is logged in.
    """
    category = creator.get("category", "other")
    language = _attr(creator.get("language") or "en")
    acct = _attr(_acct(creator))
    adult = ' · <span class="usa-tag">18+</span>' if creator.get("adult") else ""
    stats = "".join(
        f"<div>{tag(key, 'dt')}<dd>{_number(value)}</dd></div>"
        for key, value in (
            ("creator.subscribers", creator.get("subscriber_count")),
            ("creator.followers", creator.get("followers")),
        )
        if value
    )
    description = _linkify(creator.get("description") or "")
    channel = _external(creator.get("primary_url") or creator["youtube_url"], tag("creator.channel"))
    profile = _external(creator["mastodon_url"], f"@{acct}")
    body = "\n".join(
        part
        for part in (
            f'<p><a class="usa-link" href="{{filename}}/pages/{category}.md">{tag(f"cat.{category}")}</a> · {tag(ACCOUNT_TYPE_KEYS.get(creator.get("account_type"), "type.native"))}{adult}</p>',
            f'<p lang="{language}">{description}</p>' if description else "",
            f"<p>{profile} · {channel}</p>",
            f'<dl class="stats">{stats}</dl>' if stats else "",
            _follow_button(creator),
            f"{tag('creator.uploads', 'h2')}<ul class=\"videos\">{''.join(_lite_embed_html(v) for v in videos)}</ul>"
            if videos
            else "",
            f'<section data-creator-live="{acct}">{tag("creator.posts", "h2")}'
            f'<p data-hint data-i18n="creator.posts_login">{STRINGS["creator.posts_login"]}</p>'
            '<ul class="posts" data-feed hidden></ul></section>',
        )
        if part
    )
    return _page(
        creator["name"], creator["id"], body, topics=True,
        summary=f"{creator['name']} on YouTube and Mastodon (@{_acct(creator)}).",
        save_as=f"creator/{creator['id']}/index.html", url=f"creator/{creator['id']}/", status="hidden",
        Category_Slug=category,
    )


def generate_bots_page(youtubers: list[dict]) -> str:
    """Collect every automated feed/bot account on one page, grouped by topic."""
    bots = [item for item in youtubers if item.get("account_type") in BOT_ACCOUNT_TYPES]
    parts = [tag("bots.intro", "p", n=len(bots)), SCOPE_NOTE]
    for category in CATEGORY_SORTORDER:
        group = [item for item in bots if item.get("category") == category]
        if group:
            entries = _collection_list([_creator_li(creator) for creator in _by_score(group)])
            parts.append(f"<section data-group>{tag(f'cat.{category}', 'h2')}{entries}</section>")
    return _page(STRINGS["nav.bots"], "bots", "\n".join(parts), key="nav.bots", topics=True,
                 summary=STRINGS["bots.intro"].format(n=len(bots)))


def generate_bulk_follow_page(youtubers: list[dict]) -> str:
    link = f'<p><a class="usa-link" href="{{filename}}mastodon-follow.md">{tag("nav.follow")}</a></p>'
    return _page(STRINGS["nav.lists"], "bulk-follow", SCOPE_NOTE + _bulk_follow_block(youtubers, "all") + link,
                 key="nav.lists", summary=STRINGS["lists.intro"])


def generate_follow_page(youtubers: list[dict]) -> str:
    """The tool that follows a batch of creators (see follow-page.js)."""
    items = []
    for index, creator in enumerate(_by_score(_natives(youtubers))):
        acct = _attr(_acct(creator))
        items.append(
            f'<li class="usa-checkbox" {_item_attributes(creator)}>'
            f'<input class="usa-checkbox__input" id="pick-{index}" type="checkbox" value="{acct}" />'
            f'<label class="usa-checkbox__label" for="pick-{index}">{_name(creator)}'
            f"<small>@{acct}</small></label><small class=\"state\"></small></li>"
        )

    def button(key: str, name: str, css: str = " usa-button--outline", extra: str = "") -> str:
        return (
            f'<button type="button" class="usa-button{css}" data-tool="{name}" data-i18n="{key}"{extra}>'
            f"{html.escape(STRINGS[key])}</button>"
        )

    actions = (
        f'<div class="row">{button("tool.follow", "follow", "", " disabled")}'
        f'{button("tool.stop", "stop", " usa-button--secondary", " hidden")}'
        f'{button("tool.select", "select")}{button("tool.clear", "clear")}</div>'
        f'<p data-tool="selected">{tag("tool.selected", n=0)}</p><p data-tool="status" role="status"></p>'
    )
    body = (
        f"{tag('tool.intro', 'p')}{tag('tool.step1', 'h2')}"
        '<form data-tool="login"><label class="usa-label" for="server" data-i18n="tool.server">'
        f'{STRINGS["tool.server"]}</label><div class="row">'
        '<input class="usa-input" id="server" type="text" placeholder="mastodon.social" autocomplete="off" autocapitalize="none" spellcheck="false" required />'
        f'<button class="usa-button" type="submit" data-i18n="auth.login">{STRINGS["auth.login"]}</button></div></form>'
        f'<p data-tool="account" role="status">{tag("tool.out")}</p>{tag("tool.privacy", "p", "usa-hint")}'
        f"{tag('tool.step2', 'h2')}{actions}"
        + _listing('<ul class="pick" data-items>\n' + "\n".join(items) + "\n</ul>", page_size=BATCH_SIZE)
    )
    return _page(STRINGS["nav.follow"], "mastodon-follow", body, key="nav.follow", summary=STRINGS["tool.intro"])


def main() -> None:
    global FETCH_FEEDS
    parser = argparse.ArgumentParser(description="Generate Pelican pages from youtubers.json")
    parser.add_argument("--dry-run", action="store_true", help="Print output without writing files")
    parser.add_argument(
        "--no-feeds",
        action="store_true",
        help="Skip fetching YouTube RSS feeds (faster, fully offline build)",
    )
    args = parser.parse_args()
    # Skip network during dry runs and when explicitly disabled.
    FETCH_FEEDS = not (args.no_feeds or args.dry_run)
    youtubers = youtuber_store.load()
    print(f"Loaded {len(youtubers)} YouTubers")
    compute_popularity_baselines(youtubers)
    youtubers, synced = sync_reviews(youtubers)
    if synced and not args.dry_run:
        youtuber_store.save(youtubers)

    generated = {
        "home.md": generate_home_page(youtubers),
        "about.md": generate_about_page(),
        "youtubers.md": generate_youtubers_page(youtubers),
        "bots.md": generate_bots_page(youtubers),
        "bulk-follow.md": generate_bulk_follow_page(youtubers),
        "mastodon-follow.md": generate_follow_page(youtubers),
        "collections.md": generate_collections_page(youtubers),
        **{f"{category}.md": generate_category_page(category, youtubers) for category in CATEGORY_SORTORDER},
        **{
            f"creator/{creator['id']}.md": generate_creator_page(creator, creator_videos(creator))
            for creator in youtubers
        },
    }
    if args.dry_run:
        print(f"Would write {len(generated)} pages, {sum(map(len, generated.values())):,} characters")
        return
    creator_dir = PAGES_DIR / "creator"
    creator_dir.mkdir(parents=True, exist_ok=True)
    for path in creator_dir.glob("*.md"):
        if f"creator/{path.name}" not in generated:
            path.unlink()  # no longer in the catalog
            print(f"Deleted {path}")
    for filename, content in generated.items():
        (PAGES_DIR / filename).write_text(content, encoding="utf-8", newline="\n")
    print(f"Wrote {len(generated)} pages")


if __name__ == "__main__":
    main()
