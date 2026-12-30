/* Translates the page in the browser. The HTML is English; elements marked with
   data-i18n (or data-i18n-aria-label) get their text from i18n/<language>.json.
   Scripts use I18n.set(element, key, english, values), so that text they add
   also follows a later change of language. */
(function () {
  "use strict";

  var LANGUAGE_KEY = "youtuberfinder:language";
  var base = new URL("../i18n/", document.currentScript.src);
  var version = new URL(document.currentScript.src).search;
  var buttons = Array.from(document.querySelectorAll("[data-set-language]"));
  var languages = buttons.map(function (button) { return button.dataset.setLanguage; });
  var strings = {};
  var english = {}; // English texts seen so far, for switching back

  function fill(text, values) {
    return text.replace(/\{(\w+)\}/g, function (match, name) {
      var value = values && name in values ? values[name] : match;
      return typeof value === "number" ? value.toLocaleString(I18n.language) : String(value);
    });
  }

  function valuesOf(element) {
    return element.dataset.i18nVars ? JSON.parse(element.dataset.i18nVars) : null;
  }

  var I18n = window.I18n = {
    language: "en",
    preferred: "en", // chosen earlier, or the browser's
    t: function (key, text, values) { return fill(strings[key] || text, values); },
    set: function (element, key, text, values) {
      english[key] = text;
      element.dataset.i18n = key;
      if (values) element.dataset.i18nVars = JSON.stringify(values);
      else delete element.dataset.i18nVars;
      element.textContent = I18n.t(key, text, values);
    },
    clear: function (element) {
      delete element.dataset.i18n;
      delete element.dataset.i18nVars;
      element.textContent = "";
    },
  };

  function apply(root) {
    root.querySelectorAll("[data-i18n]").forEach(function (element) {
      var text = strings[element.dataset.i18n] || english[element.dataset.i18n];
      if (text) element.textContent = fill(text, valuesOf(element));
    });
    root.querySelectorAll("[data-i18n-aria-label]").forEach(function (element) {
      var text = strings[element.dataset.i18nAriaLabel];
      if (text) element.setAttribute("aria-label", text);
    });
    root.querySelectorAll("[data-number]").forEach(function (element) {
      element.textContent = Number(element.dataset.number).toLocaleString(I18n.language);
    });
  }

  async function use(language) {
    // English is only fetched to switch back: the page already is in English.
    if (language !== "en" || I18n.language !== "en") {
      var response = await fetch(new URL(language + ".json" + version, base));
      if (!response.ok) throw new Error("HTTP " + response.status);
      strings = await response.json();
      I18n.language = language;
      apply(document);
      var heading = document.querySelector("h1");
      if (heading) document.title = heading.textContent + " - YouTubers on Mastodon";
    }
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.querySelector("[data-translation-note]").hidden = language === "en";
    buttons.forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.setLanguage === language));
    });
    document.dispatchEvent(new CustomEvent("languagechange"));
  }

  function preferred() {
    var saved = null;
    try { saved = localStorage.getItem(LANGUAGE_KEY); } catch { /* storage is blocked */ }
    var wanted = [saved].concat(navigator.languages || []).map(function (tag) {
      return (tag || "").split("-")[0].toLowerCase();
    });
    return wanted.find(function (tag) { return languages.includes(tag); }) || "en";
  }

  function report(error) { console.error("Could not load the translation:", error); }

  buttons.forEach(function (button) {
    button.addEventListener("click", function () {
      try { localStorage.setItem(LANGUAGE_KEY, button.dataset.setLanguage); } catch { /* not remembered */ }
      use(button.dataset.setLanguage).catch(report);
    });
  });
  document.querySelector("[data-languages]").hidden = false;
  I18n.preferred = preferred();
  use(I18n.preferred).catch(report);
})();
