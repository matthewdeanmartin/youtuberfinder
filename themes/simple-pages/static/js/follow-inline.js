/* "Follow on Mastodon" buttons on topic and creator pages
   (<button data-follow="user@server" hidden>, from generate_pages.py).
   If the visitor is not logged in, a click logs in first, comes back to this
   page and then completes the follow. */
(function () {
  "use strict";

  var MF = window.MastodonFollow;
  var buttons = Array.from(document.querySelectorAll("[data-follow]"));
  var LABELS = {
    working: ["follow.working", "Following…"],
    following: ["follow.done", "Following"],
    already: ["follow.done", "Following"],
    requested: ["follow.requested", "Follow requested"],
    failed: ["follow.failed", "Could not follow. Try again"],
  };

  function show(button, state) {
    I18n.set(button, LABELS[state][0], LABELS[state][1]);
    button.disabled = state !== "failed";
  }

  async function follow(button) {
    show(button, "working");
    button.title = "";
    try {
      show(button, await MF.follow(button.dataset.follow));
    } catch (error) {
      show(button, "failed");
      button.title = error.message;
    }
  }

  async function onClick(button) {
    if (MF.isConnected()) return follow(button);
    var server = MF.getInstance() || window.prompt(
      I18n.t("auth.server", "Your Mastodon server, for example mastodon.social")
    );
    if (!server || !MF.setInstance(server)) return;
    show(button, "working");
    try {
      await MF.beginAuthorize(button.dataset.follow); // leaves the page
    } catch (error) {
      MF.logout(); // forget the server, so the next click asks again
      show(button, "failed");
      button.title = error.message;
    }
  }

  async function start() {
    buttons.forEach(function (button) {
      button.hidden = false;
      button.addEventListener("click", function () { onClick(button); });
    });
    try {
      await MF.handleCallback();
    } catch {
      return; // the header shows the error
    }
    if (!MF.isConnected()) return;

    var pending = MF.getPendingFollow();
    MF.clearPendingFollow();
    var waiting = pending && buttons.find(function (button) { return button.dataset.follow === pending; });
    if (waiting) await follow(waiting);
    if (!buttons.length) return;

    var followed = new Set(await MF.alreadyFollowing(buttons.map(function (button) { return button.dataset.follow; })));
    buttons.forEach(function (button) {
      if (followed.has(button.dataset.follow)) show(button, "already");
    });
  }

  start().catch(function (error) { console.error("Could not load whom you follow:", error); });
})();
