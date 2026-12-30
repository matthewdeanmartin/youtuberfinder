/* Which creators to show, by language. Choosing a site language also chooses
   creators who use it, on every page, until the visitor asks for all languages.
   A page with nobody in that language says so and shows everyone.
   An entry has the languages of the profile and of the videos, which can differ.
   Markup: data-lang on entries, data-counts on topic cards, data-scope for the note. */
(function () {
  "use strict";

  var KEY = "youtuberfinder:creators";
  var note = document.querySelector("[data-scope]");
  var listing = document.querySelector("[data-listing]");
  var bulk = document.querySelector("[data-bulk]");
  var cards = Array.from(document.querySelectorAll("[data-counts]")).map(function (card) {
    var count = card.querySelector("[data-i18n='list.count']");
    return { element: card, count: count, byLanguage: JSON.parse(card.dataset.counts), total: JSON.parse(count.dataset.i18nVars).n };
  });
  // Lists without controls of their own; listing.js handles the others.
  var plain = Array.from(document.querySelectorAll("[data-item]")).filter(function (item) {
    return !item.closest("[data-listing]");
  });

  var present = new Set();
  function addLanguages(languages) { languages.split(" ").forEach(present.add, present); }
  if (listing) listing.querySelectorAll("[data-item]").forEach(function (item) { addLanguages(item.dataset.lang); });
  else if (bulk) JSON.parse(bulk.dataset.handles).forEach(function (entry) { addLanguages(entry[1]); });
  else {
    plain.forEach(function (item) { addLanguages(item.dataset.lang); });
    cards.forEach(function (card) { Object.keys(card.byLanguage).forEach(present.add, present); });
  }

  var wanted = null; // "" is all languages
  try { wanted = localStorage.getItem(KEY); } catch { /* storage is blocked */ }
  // English is also what visitors get whose language the site lacks, so it only
  // narrows the lists once somebody chooses it.
  if (wanted === null) wanted = I18n.preferred === "en" ? "" : I18n.preferred;

  var Creators = window.Creators = {
    /* The language this page is narrowed to, or "" for all. */
    language: function () { return present.has(wanted) ? wanted : ""; },
    /* Whether to show an entry, given its languages, for example "en de". */
    allows: function (languages) {
      var language = Creators.language();
      return !language || languages.split(" ").includes(language);
    },
    set: function (language) {
      wanted = language;
      try { localStorage.setItem(KEY, language); } catch { /* not remembered */ }
      draw();
      document.dispatchEvent(new CustomEvent("creatorschange"));
    },
  };

  function drawNote() {
    if (!note) return;
    note.hidden = !wanted;
    note.replaceChildren();
    if (!wanted) return;
    var values = { language: new Intl.DisplayNames([I18n.language], { type: "language" }).of(wanted) };
    var text = document.createElement("span");
    note.append(text);
    if (!Creators.language()) {
      I18n.set(text, "scope.none", "No creators here yet in this language: {language}. Showing all languages.", values);
      return;
    }
    I18n.set(text, "scope.only", "Showing creators in one language: {language}.", values);
    var all = document.createElement("button");
    all.type = "button";
    all.className = "usa-button usa-button--unstyled";
    all.addEventListener("click", function () { Creators.set(""); });
    I18n.set(all, "scope.all", "Show all languages");
    note.append(" ", all);
  }

  function draw() {
    var language = Creators.language();
    drawNote();
    cards.forEach(function (card) {
      var n = language ? card.byLanguage[language] || 0 : card.total;
      card.element.hidden = !n;
      I18n.set(card.count, "list.count", "Creators: {n}", { n: n });
    });
    plain.forEach(function (item) { item.hidden = !Creators.allows(item.dataset.lang); });
    document.querySelectorAll("[data-group]").forEach(function (group) {
      group.hidden = !group.querySelector("[data-item]:not([hidden])");
    });
  }

  document.querySelectorAll("[data-set-language]").forEach(function (button) {
    button.addEventListener("click", function () { Creators.set(button.dataset.setLanguage); });
  });
  document.addEventListener("languagechange", drawNote);
  draw();
})();
