/* The follow tool (/mastodon-follow/). Nothing is chosen beforehand, and one
   click follows at most 50 accounts. Markup: generate_follow_page(). */
(function () {
  "use strict";

  var LIMIT = 50;
  var MF = window.MastodonFollow;
  var tool = {};
  document.querySelectorAll("[data-tool]").forEach(function (element) { tool[element.dataset.tool] = element; });
  var boxes = Array.from(document.querySelectorAll(".pick input"));
  var STATES = {
    working: ["follow.working", "Following…"],
    following: ["follow.done", "Following"],
    already: ["follow.done", "Following"],
    requested: ["follow.requested", "Follow requested"],
    failed: ["follow.failed", "Could not follow. Try again"],
  };
  var done = new Set(); // boxes already followed or requested
  var running = false;
  var stopping = false;

  function selected() { return boxes.filter(function (box) { return box.checked; }); }

  function mark(box, state, detail) {
    var label = box.closest("li").querySelector(".state");
    I18n.set(label, STATES[state][0], STATES[state][1]);
    label.title = detail || "";
    if (state !== "working" && state !== "failed") {
      done.add(box);
      box.checked = false;
    }
  }

  function update() {
    var count = selected().length;
    I18n.set(tool.selected, "tool.selected", "Selected: {n} of 50", { n: count });
    boxes.forEach(function (box) {
      box.disabled = running || done.has(box) || (count >= LIMIT && !box.checked);
    });
    tool.follow.disabled = running || !count || !MF.isConnected();
    tool.select.disabled = tool.clear.disabled = running;
    tool.stop.hidden = !running;
  }

  function clear() { boxes.forEach(function (box) { box.checked = false; }); }

  tool.select.addEventListener("click", function () {
    clear();
    boxes
      .filter(function (box) { return !box.closest("li").hidden && !done.has(box); })
      .slice(0, LIMIT)
      .forEach(function (box) { box.checked = true; });
    update();
  });
  tool.clear.addEventListener("click", function () { clear(); update(); });
  tool.stop.addEventListener("click", function () { stopping = true; tool.stop.disabled = true; });
  document.querySelector(".pick").addEventListener("change", update);

  tool.follow.addEventListener("click", async function () {
    var queue = selected().slice(0, LIMIT);
    var tally = { followed: 0, requested: 0, already: 0, failed: 0 };
    var ended = null; // an error that makes going on pointless
    running = true;
    stopping = tool.stop.disabled = false;
    for (var i = 0; i < queue.length && !stopping && !ended; i++) {
      I18n.set(tool.status, "tool.progress", "Done: {done} of {total}", { done: i, total: queue.length });
      mark(queue[i], "working");
      update();
      try {
        var state = await MF.follow(queue[i].value);
        mark(queue[i], state);
        tally[state === "following" ? "followed" : state] += 1;
      } catch (error) {
        mark(queue[i], "failed", error.message);
        tally.failed += 1;
        if (error.status === 429 || error.status === 401) ended = error;
      }
    }
    running = false;
    update();
    var hint = document.createElement("span");
    if (ended && ended.status === 429) {
      I18n.set(hint, "tool.limited", "Your server asked for a pause, so following has stopped. Try again in a few minutes.");
    } else if (ended) {
      I18n.set(hint, "auth.failed", "Login failed: {error}", { error: ended.message });
    } else {
      I18n.set(hint, "tool.more", "To follow more, select the next page.");
    }
    var summary = document.createElement("span");
    I18n.set(summary, "tool.finished",
      "Followed: {followed}. Requested: {requested}. Already following: {already}. Failed: {failed}.", tally);
    I18n.clear(tool.status);
    tool.status.append(summary, " ", hint);
  });

  tool.login.addEventListener("submit", function (event) {
    event.preventDefault();
    var fail = function (message) {
      I18n.set(tool.account, "auth.failed", "Login failed: {error}", { error: message });
    };
    var input = tool.login.querySelector("input");
    if (!MF.setInstance(input.value)) return fail(input.value);
    MF.beginAuthorize().catch(function (error) { fail(error.message); });
  });

  async function start() {
    update();
    try {
      await MF.handleCallback();
    } catch {
      return; // the header shows the error
    }
    if (!MF.isConnected()) return;
    tool.login.hidden = true;
    I18n.set(tool.account, "tool.in", "Logged in on {server}.", { server: MF.getInstance() });
    update();
    var followed = new Set(await MF.alreadyFollowing(boxes.map(function (box) { return box.value; })));
    boxes.forEach(function (box) { if (followed.has(box.value)) mark(box, "already"); });
    update();
  }

  start().catch(function (error) { console.error("Could not load whom you follow:", error); });
})();
