UV ?= uv
PELICANOPTS=

BASEDIR=$(CURDIR)
INPUTDIR=$(BASEDIR)/content
OUTPUTDIR=$(BASEDIR)/output
CONFFILE=$(BASEDIR)/pelicanconf.py
PUBLISHCONF=$(BASEDIR)/publishconf.py

help:
	@echo 'Makefile for YouTubers on Mastodon'
	@echo ''
	@echo 'Page generation:'
	@echo '   make generate-pages    generate Pelican pages from data/ JSON'
	@echo '   make stubs             generate stub review/bio files'
	@echo ''
	@echo 'Site build:'
	@echo '   make html              (re)generate the web site'
	@echo '   make build             generate-pages + html'
	@echo '   make clean             remove the generated files'
	@echo '   make serve             serve site at http://localhost:8000'
	@echo '   make devserver         serve and auto-regenerate on change'
	@echo '   make publish           generate using production settings'
	@echo ''
	@echo 'Quality gates:'
	@echo '   make quality-python    lint generated HTML artifacts and internal links'
	@echo '   make quality-node      validate HTML, CSS browser support, and a11y'
	@echo '   make quality           build (production) + all quality gates (mirrors GHA)'

generate-pages:
	$(UV) run python generate_pages.py

stubs:
	$(UV) run python generate_review_stubs.py

build: generate-pages html

theme:
	npm run --silent theme

html: theme
	$(UV) run pelican "$(INPUTDIR)" -o "$(OUTPUTDIR)" -s "$(CONFFILE)" $(PELICANOPTS)
	$(UV) run python scripts/add_csp.py --site-dir "$(OUTPUTDIR)"

clean:
	$(UV) run python -c "import shutil; shutil.rmtree('output', ignore_errors=True)"

serve: theme
	$(UV) run pelican -l "$(INPUTDIR)" -o "$(OUTPUTDIR)" -s "$(CONFFILE)" $(PELICANOPTS)

devserver: theme
	$(UV) run pelican -lr "$(INPUTDIR)" -o "$(OUTPUTDIR)" -s "$(CONFFILE)" $(PELICANOPTS)

publish: theme
	$(UV) run pelican "$(INPUTDIR)" -o "$(OUTPUTDIR)" -s "$(PUBLISHCONF)" $(PELICANOPTS)
	$(UV) run python scripts/add_csp.py --site-dir "$(OUTPUTDIR)"

# Build with production settings then run all quality gates — mirrors GHA exactly.
# Uses publishconf.py (RELATIVE_URLS=False, feeds enabled) so the same HTML
# that will be deployed is validated.
quality-python: publish
	$(UV) run python -m unittest discover -s tests
	$(UV) run python scripts/check_pelican_artifacts.py --site-dir "$(OUTPUTDIR)" --siteurl /youtuberfinder
	$(UV) run python scripts/check_links.py --site-dir "$(OUTPUTDIR)" --internal-only --siteurl https://matthewdeanmartin.github.io/youtuberfinder

quality-node: publish
	node --test "tests/*.test.mjs"
	npm run quality

quality: build quality-python quality-node

.PHONY: help generate-pages stubs build html clean serve devserver publish theme quality-python quality-node quality
