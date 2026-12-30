# YouTubers on Mastodon

[Product page](https://matthewdeanmartin.github.io/youtuberfinder/)

A static directory of YouTube creators and channel feeds found through Mastodon profile evidence.

This website makes it easier to find YouTube creators on Mastodon and distinguish creator-run
profiles from automated channel feeds.

## Features

- **Topic categories**: Browse technology, gaming, education, music, art, news, culture, hobbies, and institutions.
- **Every language**: Creators are listed whatever language they use, and can be filtered by it.
- **Translated interface**: English, Spanish, French, German, Portuguese, Japanese, Chinese, Russian and Arabic.
- **Follow tool and lists**: Follow, copy or download at most 50 accounts at a time.
- **Mastodon Collections**: Nine topic Collections of up to 25 recently active creators.
- **Honest account labels**: Native profiles are separated from RSS feeds, bots, and bridges.
- **Comprehensive Quality Gates**: Built-in HTML validation, link checking, browser compatibility audit, and accessibility (WCAG2AA) verification.

## Architecture

This site is built with:
- **[Pelican](https://getpelican.com/)**: Python static site generator.
- **Mastodon-first discovery**: profile searches are collected into a local SQLite evidence store.
- **Curated JSON directory**: `data/youtubers.json` contains only publishable creators.
- **[USWDS](https://designsystem.digital.gov/)**: the official npm package, compiled with Sass. Colors and
  fonts are set in `themes/simple-pages/scss/_settings.scss`, and page layout in `site.scss`.
- **Vanilla JavaScript** in `themes/simple-pages/static/js`, with no inline scripts.

## Development Tasks

The project uses `just` (or `make`) for task running:

```bash
# Install and synchronize Python and Node dependencies
just sync
npm install

# Generate content files from data/youtubers.json
just generate-pages

# Generate stub profiles for unreviewed creators
just stubs

# Build the Pelican HTML site
just html

# Build the site and serve with auto-reload
just devserver

# Run all quality checks (HTML, CSS compatibility, Links, a11y)
just quality
```

### Updating USWDS

```bash
npm update @uswds/uswds
just build
just quality
```

### Translations

All interface text is in `themes/simple-pages/static/i18n/`, one file per language. `en.json` is the
source for the generated HTML, and `i18n.js` swaps in the other languages in the browser. To add a
language, add its file there and a line to `LANGUAGES` in `pelicanconf.py`. The translations were
machine-made and need review by native speakers.

## Mastodon-first discovery pipeline

The discovery direction is intentionally Mastodon → YouTube. The number of YouTube channels is
effectively unbounded, while the set of Mastodon profiles that identify themselves as YouTube
creators is tractable.

Copy `.env.example` to `.env` and supply a Mastodon application access token. `.env` and the local
SQLite database are gitignored.

```bash
# Search profile metadata across broad YouTube topics. Results are upserted,
# so this can be run repeatedly with more queries or pages.
just discover-mastodon
just discover-mastodon --query "retro computing youtube" --pages 20

# Inspect profiles whose bio or profile fields contain a direct YouTube channel URL.
just mastodon-candidates --limit 200

# Categorize every evidence-backed profile, then publish the catalog.
just categorize-mastodon
just publish-candidates
just build
```

### Seeding from Wikidata

Wikidata records both a YouTube channel ID (property `P2397`) and a Mastodon
address (`P4033`) for many notable creators and organisations. That makes it a
*YouTube-first* seed source: instead of guessing topical search terms, we pull
accounts already cross-referenced to a channel, then run each Mastodon handle
through the same evidence store and publish gates.

```bash
# Fetch Wikidata creators (cached to .cache/), resolve each Mastodon handle,
# and store it with the Wikidata channel as fallback evidence.
just seed-wikidata
just seed-wikidata --refresh            # re-query Wikidata instead of using the cache
just seed-wikidata --max-items 200      # cap how many items to process
```

The Wikidata YouTube channel is only used as fallback evidence — a channel link
found in the profile itself always wins. Accounts without a post in the last year
are left out. Language is only a label: it never excludes anyone.

Candidates are stored in `data/mastodon_candidates.sqlite`, including the raw Mastodon account,
the query that found it, and the exact bio/profile-field evidence for each YouTube channel link.
A profile mentioning YouTube without linking a channel does not qualify. Category, confidence,
matched terms, and account type are stored for review. Native accounts are included in follow
packs; automated channel feeds remain discoverable in the directory but are clearly labeled.

Automatic categories are intentionally reviewable. Add durable human corrections to
`data/category_overrides.json`, keyed by the full `user@server` Mastodon address; publishing marks
those classifications as `curated`. An entry can also correct a wrongly guessed `language`, or
set `"adult": true` to tag the account 18+.

Publishing stops if more than a fifth of the current creators would disappear, which usually means the
local database is incomplete. Run `just seed-mastodon` first, or pass
`--allow-shrink`. If the database is out of date, `--add-only` adds new creators and leaves the current ones alone.

## Removing someone

```bash
just forget user@server "reason"
just build
```

Use this when someone asks to be removed, or when you do not want to list them. The reason is
kept in `data/decisions.local.json`, which git ignores: back it up yourself. The command deletes the entry and adds a SHA-256 hash of the address to `data/removed_accounts.json`, so that
publishing never adds the account again. The hash hides the name from casual readers only: anyone can
hash a known address and compare. Earlier entries also remain in the git history.

## Mastodon Collections

The `@youtuberfinder@mastodon.social` account publishes one Collection for each directory topic except Institutions.
Membership is intentionally selective: a creator must use a native account, upload to YouTube
within the last 365 days, post on Mastodon within the last 90 days, and permit public automatic
Collection inclusion. Eligible incumbents remain in place; vacancies are filled by a balanced
score using Mastodon followers and YouTube subscribers.

Preview a reconciliation without changing Mastodon:

```bash
just sync-collections
```

For the first live sync, create an access token with `read:accounts`, `read:collections`, and
`write:collections`, set `MASTODON_ACCESS_TOKEN` in `.env`, and run:

```bash
just sync-collections --apply
just generate-pages
```

The live run writes stable Collection IDs and public URLs to `data/mastodon_collections.json`.
Commit that file so the site can link directly to every Collection. Subsequent reconciliation is
idempotent. GitHub Actions runs it on the first day of each month; add the same token as the
`MASTODON_ACCESS_TOKEN` repository secret.

## Contributing

Suggestions are welcome! To add a creator:
1. Ensure the creator has a YouTube channel and a working Mastodon profile.
2. Add them to `data/youtubers.json`.
3. Run `just check-mastodon` and `just build`.
