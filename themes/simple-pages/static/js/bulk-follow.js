/* Follow lists: copy or download addresses, 50 at a time. */
(function () {
  "use strict";

  var BATCH = 50;
  var section = document.querySelector("[data-bulk]");
  if (!section) return;

  var entries = JSON.parse(section.dataset.handles); // [address, language]
  var handles;
  var text = section.querySelector("textarea");
  var copy = section.querySelector("[data-copy]");
  var start = 0;

  function choose() {
    handles = entries
      .filter(function (entry) { return Creators.allows(entry[1]); })
      .map(function (entry) { return entry[0]; });
    start = 0;
    show();
  }

  function batch() { return handles.slice(start, start + BATCH); }

  function show() {
    text.value = batch().join("\n");
    I18n.set(section.querySelector("[data-range]"), "lists.range", "Accounts {from} to {to} of {total}", {
      from: start + 1, to: start + batch().length, total: handles.length,
    });
    I18n.set(copy, "lists.copy", "Copy addresses");
    next.hidden = handles.length <= BATCH;
  }

  copy.addEventListener("click", async function () {
    try {
      await navigator.clipboard.writeText(text.value);
      I18n.set(copy, "lists.copied", "Copied");
    } catch {
      text.select(); // no clipboard access: leave the text ready for Ctrl+C
    }
  });

  section.querySelector("[data-download]").addEventListener("click", function () {
    var rows = ["Account address,Show boosts,Notify on new posts,Languages"].concat(
      batch().map(function (handle) { return handle.slice(1) + ",true,false,"; })
    );
    var link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([rows.join("\n") + "\n"], { type: "text/csv;charset=utf-8" }));
    link.download = "mastodon-follows-" + section.dataset.bulk + "-" + (start + 1) + "-" + (start + rows.length - 1) + ".csv";
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  });

  var next = section.querySelector("[data-next]");
  next.addEventListener("click", function () {
    start = start + BATCH < handles.length ? start + BATCH : 0;
    show();
  });

  document.addEventListener("creatorschange", choose);
  section.querySelector("[data-buttons]").hidden = false;
  choose();
})();
