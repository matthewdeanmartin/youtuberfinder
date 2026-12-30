/* Creator pages.
   1. Videos: a thumbnail becomes the YouTube player only when it is clicked,
      so nothing is sent to YouTube's player before that.
   2. Posts: a logged-in visitor also sees the creator's latest posts. */
(function () {
  "use strict";

  var MF = window.MastodonFollow;

  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-video-id]");
    if (!button) return;
    var player = document.createElement("iframe");
    player.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
    player.allowFullscreen = true;
    // YouTube refuses to play (error 153) without a referrer.
    player.referrerPolicy = "strict-origin-when-cross-origin";
    player.title = button.dataset.videoTitle || I18n.t("creator.play", "Play video");
    player.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(button.dataset.videoId) + "?autoplay=1";
    button.replaceWith(player);
    player.focus();
  });

  /* Copy a post's text, line breaks and web links, and no other HTML. */
  function copySafely(from, to) {
    from.childNodes.forEach(function (node) {
      if (node.nodeType === Node.TEXT_NODE) {
        to.append(node.data);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE || ["SCRIPT", "STYLE", "TEMPLATE"].includes(node.tagName)) return;
      var copy = to;
      if (node.tagName === "A" && /^https?:/i.test(node.getAttribute("href") || "")) {
        copy = document.createElement("a");
        copy.className = "usa-link";
        copy.href = node.getAttribute("href");
        copy.target = "_blank";
        copy.rel = "noopener noreferrer nofollow";
      } else if (["P", "BR", "SPAN", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "CODE", "STRONG", "EM"].includes(node.tagName)) {
        copy = document.createElement(node.tagName);
        // Mastodon hides the ends of long links with this class.
        if (node.classList.contains("invisible")) copy.className = "invisible";
      }
      if (copy !== to) to.append(copy);
      copySafely(node, copy);
    });
  }

  function videoIds(status) {
    var text = (status.content || "") + " " + (status.card ? status.card.url : "");
    var pattern = /(?:youtube\.com\/(?:watch\?(?:[^"'\s<>]*?&(?:amp;)?)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/g;
    return Array.from(new Set(Array.from(text.matchAll(pattern), function (match) { return match[1]; })));
  }

  function videoCard(id) {
    var button = document.createElement("button");
    button.type = "button";
    button.dataset.videoId = id;
    button.setAttribute("aria-label", I18n.t("creator.play", "Play video"));
    var image = document.createElement("img");
    image.src = "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg";
    image.alt = "";
    image.loading = "lazy";
    var arrow = document.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "▶";
    button.append(image, arrow);
    var item = document.createElement("li");
    item.append(button);
    return item;
  }

  function post(status) {
    var item = document.createElement("li");
    var body = document.createElement("div");
    if (status.language) body.lang = status.language;
    if (status.spoiler_text) {
      var warning = document.createElement("strong");
      warning.textContent = status.spoiler_text;
      body.append(warning);
    } else {
      copySafely(new DOMParser().parseFromString(status.content || "", "text/html").body, body);
    }
    item.append(body);
    var ids = status.spoiler_text ? [] : videoIds(status);
    if (ids.length) {
      var videos = document.createElement("ul");
      videos.className = "videos";
      videos.append.apply(videos, ids.map(videoCard));
      item.append(videos);
    }
    if (/^https?:/i.test(status.url || "")) {
      var link = document.createElement("a");
      link.className = "usa-link";
      link.href = status.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = status.created_at.slice(0, 10);
      item.append(link);
    }
    return item;
  }

  async function showPosts(section) {
    var hint = section.querySelector("[data-hint]");
    try {
      await MF.handleCallback();
    } catch {
      return; // the header shows the error
    }
    if (!MF.isConnected()) return;
    I18n.set(hint, "creator.posts_loading", "Loading recent posts…");
    try {
      var account = await MF.resolveAccount(section.dataset.creatorLive);
      var statuses = await MF.accountStatuses(account.id, { limit: 10 });
      if (!statuses.length) {
        I18n.set(hint, "creator.posts_none", "No recent public posts.");
        return;
      }
      var feed = section.querySelector("[data-feed]");
      feed.replaceChildren.apply(feed, statuses.map(post));
      feed.hidden = false;
      hint.hidden = true;
    } catch (error) {
      I18n.set(hint, "creator.posts_failed", "Could not load posts: {error}", { error: error.message });
    }
  }

  var section = document.querySelector("[data-creator-live]");
  if (section) showPosts(section);
})();
