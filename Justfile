# YouTubers on Mastodon — task runner
# Run `just` to see available recipes.

set dotenv-load := true
set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# ── Dependency management ──────────────────────────────────────────────────────

# Install / sync Python dependencies
sync:
    uv sync

# ── Page generation ────────────────────────────────────────────────────────────

# Regenerate all Pelican content pages from data/youtubers.json
generate-pages:
    uv run python generate_pages.py

# Preview page generation without writing
generate-pages-dry-run:
    uv run python generate_pages.py --dry-run

# Search Mastodon profiles first and persist all candidates/evidence in SQLite.
discover-mastodon *args:
    uv run python -m pipeline.discover_mastodon collect {{args}}

# Import the current published directory into the candidate database.
seed-mastodon:
    uv run python -m pipeline.discover_mastodon seed

# Look up curated well-known creators by address (finds non-topical handles).
seed-known:
    uv run python -m pipeline.discover_mastodon seed-known

# Seed from Wikidata: items with both a YouTube channel (P2397) and Mastodon (P4033).
seed-wikidata *args:
    uv run python -m pipeline.discover_mastodon seed-wikidata {{args}}

# Preview removal of entries without YouTube channel evidence (profile or Wikidata).
audit-creators:
    uv run python -m pipeline.discover_mastodon audit

# Remove entries without YouTube channel evidence from data/youtubers.json.
prune-creators:
    uv run python -m pipeline.discover_mastodon audit --write

# Review discovered profiles that have direct YouTube channel links.
mastodon-candidates *args:
    uv run python -m pipeline.discover_mastodon report {{args}}

# Categorize all YouTube-linked profiles and store reviewable evidence in SQLite.
categorize-mastodon:
    uv run python -m pipeline.discover_mastodon classify

# Publish the categorized candidate catalog to data/youtubers.json.
publish-candidates *args:
    uv run python -m pipeline.publish_candidates {{args}}

# Remove an account, and never list it again.
# Usage: just forget user@server "reason" (the reason stays on this machine)
forget acct reason="":
    uv run python -m pipeline.removals {{acct}} --reason="{{reason}}"

# Preview or apply the monthly Mastodon Collection reconciliation.
# Dry-run is the default; pass --apply only when live changes are intended.
sync-collections *args:
    uv run python scripts/sync_mastodon_collections.py {{args}}

# Generate stub articles for all unreviewed YouTubers
stubs:
    uv run python generate_review_stubs.py

# Overwrite all existing stubs (use with care — destroys hand-written prose)
stubs-force:
    uv run python generate_review_stubs.py --overwrite

# ── Site build ─────────────────────────────────────────────────────────────────

# Compile USWDS and the site's styles (needs `npm install` once).
# To take a USWDS update: npm update @uswds/uswds, then just build.
theme:
    npm run --silent theme

# Build the Pelican site
html: theme
    uv run python -m pelican content -o output -s pelicanconf.py
    uv run python scripts/add_csp.py

# Full build: regenerate pages into a clean output directory.
build: generate-pages clean html

# Remove generated output
clean:
    uv run python -c "import shutil, pathlib; shutil.rmtree('output', ignore_errors=True)"

# Serve with live reload (Ctrl-C to stop)
serve: theme
    uv run python -m pelican --listen content -o output -s pelicanconf.py

# Serve and auto-regenerate on content changes
devserver: theme
    uv run python -m pelican --listen --autoreload content -o output -s pelicanconf.py

# Generate production HTML (publishconf uses DELETE_OUTPUT_DIRECTORY=True)
publish: generate-pages theme
    uv run python -m pelican content -o output -s publishconf.py
    uv run python scripts/add_csp.py

# ── Quality gates ─────────────────────────────────────────────────────────────

# Python-only deterministic gates: generated artifact lint + internal links
quality-python: html
    uv run python -m unittest discover -s tests
    uv run python scripts/check_pelican_artifacts.py --site-dir output
    uv run python scripts/check_links.py --site-dir output --internal-only

# Cached external link audit
quality-links: html
    uv run python scripts/check_mastodon_links.py
    uv run python scripts/check_links.py --site-dir output

# Verify source Mastodon accounts through each server's API
check-mastodon:
    uv run python scripts/check_mastodon_links.py

# Node-only gates: HTML validation, CSS browser support, accessibility
quality-node: html
    node --test "tests/*.test.mjs"
    npm run quality

# Full quality pass
quality: build quality-python quality-node
