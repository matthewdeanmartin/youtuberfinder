/* Search, language filter, sorting and pages for one long list.
   Markup: generate_pages.py, _listing(). Without JavaScript the whole list shows. */
(function () {
  "use strict";

  var root = document.querySelector("[data-listing]");
  if (!root) return;

  var list = root.querySelector("[data-items]");
  var items = Array.from(list.querySelectorAll("[data-item]"));
  var search = root.querySelector("#list-search");
  var language = root.querySelector("#list-language");
  var count = root.querySelector("[data-count]");
  var pager = root.querySelector("[data-pager]");
  var sorts = Array.from(root.querySelectorAll("[data-sort]"));
  var pageSize = Number(root.dataset.pageSize);
  var page = 1;
  var matches = items;

  function plain(text) { return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase(); }
  var names = new Map(items.map(function (item) { return [item, plain(item.dataset.name)]; }));

  function show() {
    var pages = Math.max(1, Math.ceil(matches.length / pageSize));
    page = Math.min(page, pages);
    var visible = new Set(matches.slice((page - 1) * pageSize, page * pageSize));
    items.forEach(function (item) { item.hidden = !visible.has(item); });
    if (matches.length) I18n.set(count, "list.count", "Creators: {n}", { n: matches.length });
    else I18n.set(count, "list.empty", "No creators match.");
    drawPager(pages);
    document.dispatchEvent(new CustomEvent("listingchange"));
  }

  function filter() {
    var query = plain(search.value.trim());
    matches = items.filter(function (item) {
      return names.get(item).includes(query) && Creators.allows(item.dataset.lang);
    });
    page = 1;
    show();
  }

  function sort(mode) {
    if (mode === "shuffle") {
      for (var i = items.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var swap = items[i]; items[i] = items[j]; items[j] = swap;
      }
    } else {
      items.sort(function (a, b) {
        var difference = mode === "alpha" ? 0 : Number(b.dataset[mode]) - Number(a.dataset[mode]);
        return difference || a.dataset.name.localeCompare(b.dataset.name);
      });
    }
    list.append.apply(list, items);
    sorts.forEach(function (button) {
      var on = button.dataset.sort === mode;
      button.setAttribute("aria-pressed", String(on));
      button.classList.toggle("usa-button--outline", !on);
    });
    filter();
  }

  /* First, last, and the pages around the current one; null is a gap. */
  function pageNumbers(pages) {
    var numbers = [];
    for (var n = 1; n <= pages; n++) {
      if (n === 1 || n === pages || Math.abs(n - page) <= 1) numbers.push(n);
      else if (numbers[numbers.length - 1] !== null) numbers.push(null);
    }
    return numbers;
  }

  function drawPager(pages) {
    pager.hidden = pages < 2;
    var ul = document.createElement("ul");
    ul.className = "usa-pagination__list";
    function add(content, css) {
      var li = document.createElement("li");
      li.className = "usa-pagination__item " + css;
      li.append(content);
      ul.append(li);
    }
    function button(target, css) {
      var element = document.createElement("button");
      element.type = "button";
      element.className = css;
      element.addEventListener("click", function () {
        page = target;
        show();
        root.focus({ preventScroll: true });
        root.scrollIntoView();
      });
      return element;
    }
    if (page > 1) {
      var previous = button(page - 1, "usa-pagination__link usa-pagination__previous-page");
      I18n.set(previous, "pager.previous", "Previous");
      add(previous, "usa-pagination__arrow");
    }
    pageNumbers(pages).forEach(function (number) {
      if (number === null) {
        var gap = document.createElement("span");
        gap.textContent = "…";
        add(gap, "usa-pagination__overflow");
        return;
      }
      var element = button(number, "usa-pagination__button" + (number === page ? " usa-current" : ""));
      element.textContent = number.toLocaleString(I18n.language);
      element.setAttribute("aria-label", I18n.t("pager.page", "Page {n}", { n: number }));
      if (number === page) element.setAttribute("aria-current", "page");
      add(element, "usa-pagination__page-no");
    });
    if (page < pages) {
      var next = button(page + 1, "usa-pagination__link usa-pagination__next-page");
      I18n.set(next, "pager.next", "Next");
      add(next, "usa-pagination__arrow");
    }
    pager.replaceChildren(ul);
  }

  /* The creators' languages, named in the site's language. */
  function drawLanguages() {
    var names = new Intl.DisplayNames([I18n.language], { type: "language" });
    var tally = {};
    items.forEach(function (item) {
      item.dataset.lang.split(" ").forEach(function (tag) { tally[tag] = (tally[tag] || 0) + 1; });
    });
    var options = Object.keys(tally)
      .map(function (tag) { return new Option(names.of(tag) + " (" + tally[tag].toLocaleString(I18n.language) + ")", tag); })
      .sort(function (a, b) { return a.text.localeCompare(b.text, I18n.language); });
    language.replaceChildren.apply(language, [language.options[0]].concat(options));
    language.value = Creators.language();
  }

  search.addEventListener("input", filter);
  language.addEventListener("change", function () { Creators.set(language.value); });
  document.addEventListener("creatorschange", function () { language.value = Creators.language(); filter(); });
  sorts.forEach(function (button) {
    button.addEventListener("click", function () { sort(button.dataset.sort); });
  });
  document.addEventListener("languagechange", function () { drawLanguages(); show(); });

  root.querySelector("[data-controls]").hidden = false;
  drawLanguages();
  sort("score");
})();
