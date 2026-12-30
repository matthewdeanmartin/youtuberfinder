"""Heuristic language labels for creators, without dependencies.

Every language is welcome in the directory. The label only drives the site's
language filter, so a wrong guess hides nobody by default. Two stages:

1. **Script test**: kana means Japanese, hangul Korean, Cyrillic Russian, etc.
2. **Function words**: for Latin script, count short words that are common in
   one language ("und", "avec", "dla") and compare with the English count.

Bios are short, so some guesses are wrong. Correct them with a ``language`` key
in ``data/category_overrides.json``. Returns a BCP 47 base tag such as "de".
"""
from __future__ import annotations

import re
import unicodedata
from collections import Counter

STOPWORDS: dict[str, frozenset[str]] = {
    language: frozenset(words.split())
    for language, words in {
        "en": "the and of for with is are to in on we our you your by from at my about this that it as be not an "
              "who all have has i'm it's",
        "de": "der die das und für den dem des ein eine ist von mit sich auf im zu wir uns unsere nicht auch über "
              "oder aus bei wird werden hier am zum zur seit ich vom offizieller deutsche deutschen",
        "nl": "het een voor wij onze van met niet ook naar zijn wordt worden deze dit tussen bij uit",
        "fr": "les une pour nous vous avec dans sur est sont pas qui plus aux notre votre cette depuis leur ses ces "
              "été du et le la des au compte officiel",
        "es": "los las una para con por del como más nuestra nuestro somos este esta desde está también pero sus "
              "comunicación el en es y que",
        "pt": "uma para com por não mais nossa nosso somos são também do da dos das em os ao pela pelo",
        "it": "gli una per con del della delle dei nel nella che sono non più anche il di e è dal al",
        "ca": "els les una per amb del som aquest aquesta més també dels i el al les",
        "pl": "się nie jest dla oraz przez jak na z w o od do i",
        "da": "og af til med på der ikke fra et det er en vi",
        "sv": "och att för med på av är som inte från ett det vi",
        "cs": "je pro na se že jako nebo podle a v o",
    }.items()
}

# Two or more matching function words is a confident signal; one stray word
# (an English bio that says "von Neumann") is not enough.
STOPWORD_THRESHOLD = 2

_WORD_RE = re.compile(r"[^\W\d_]+(?:['’](?:s|m))?")
_NOISE_RE = re.compile(r"https?://\s?\S+|[@#]\s?\S+|\S+\.\S+")

_SCRIPTS = {
    "HIRAGANA": "ja", "KATAKANA": "ja", "HANGUL": "ko", "CJK": "zh",
    "CYRILLIC": "ru", "ARABIC": "ar", "HEBREW": "he", "GREEK": "el",
    "THAI": "th", "DEVANAGARI": "hi",
}


def _script_language(text: str) -> str | None:
    """The language of the main non-Latin script, if it carries the text."""
    letters = [char for char in text if char.isalpha()]
    counts = Counter(_SCRIPTS.get(unicodedata.name(char, "").split(" ")[0]) for char in letters)
    counts.pop(None, None)
    # A few decorative glyphs in an English bio do not count.
    if counts.total() < 4 or counts.total() <= 0.15 * len(letters):
        return None
    # Persian uses the Arabic script with letters of its own.
    if counts.most_common(1)[0][0] == "ar" and any(char in "پچژگکی" for char in letters):
        return "fa"
    # Japanese mixes kanji with kana; Chinese has no kana at all.
    return "ja" if counts["ja"] else counts.most_common(1)[0][0]


def _stopword_language(text: str) -> str | None:
    """Best-matching language other than English, or ``None`` if English wins."""
    tokens = set(_WORD_RE.findall(_NOISE_RE.sub(" ", text).casefold().replace("’", "'")))
    hits = {language: len(tokens & words) for language, words in STOPWORDS.items()}
    english = hits.pop("en")
    best = max(hits, key=lambda language: hits[language])
    return best if hits[best] >= STOPWORD_THRESHOLD and hits[best] > english else None


# YouTube's spelling of a language, and ours. None: no spoken language.
_AUDIO_TAGS = {"iw": "he", "nb": "no", "nn": "no", "cmn": "zh", "yue": "zh", "zxx": None, "und": None, "mul": None}


def video_language(videos: list[tuple[str, str]]) -> str | None:
    """The main language of ``(audio language label, title)`` pairs, if known.

    Uploaders pick the label, and some leave English on for videos that are not
    in English, so titles in another language win over an English label.
    """
    labels: Counter[str] = Counter()
    for label, _ in videos:
        tag = label.split("-")[0].lower()
        tag = _AUDIO_TAGS.get(tag, tag)
        if tag:
            labels[tag] += 1
    label = labels.most_common(1)[0][0] if labels else None
    if label and label != "en":
        return label
    text = unicodedata.normalize("NFKC", " ".join(title for _, title in videos))
    return _script_language(text) or _stopword_language(text) or label


def detect_language(creator: dict) -> str:
    """Return a BCP 47 base language tag for the creator."""
    name = creator.get("name") or ""
    description = creator.get("description") or ""
    # Accounts on this server always end their bio with Japanese boilerplate,
    # so only the channel name says anything about the channel.
    if "rss-mstdn.studiofreesia.com" in (creator.get("mastodon_acct") or ""):
        description = ""
    # Styled Unicode letters ("𝗢𝗳𝗳") become plain ones.
    text = unicodedata.normalize("NFKC", f"{name} {description}")
    return _script_language(text) or _stopword_language(text) or "en"
