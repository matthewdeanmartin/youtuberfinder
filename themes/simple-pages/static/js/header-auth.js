/* The login in the header of every page. Logging in returns to the same page,
   so every page finishes a login that has just come back (handleCallback). */
(function () {
  "use strict";

  var MF = window.MastodonFollow;
  var mount = document.getElementById("account");

  function button(key, text, onClick) {
    var element = document.createElement("button");
    element.type = "button";
    element.className = "usa-button usa-button--outline";
    I18n.set(element, key, text);
    element.addEventListener("click", onClick);
    return element;
  }

  function login() {
    var server = window.prompt(
      I18n.t("auth.server", "Your Mastodon server, for example mastodon.social"),
      MF.getInstance()
    );
    if (!server || !MF.setInstance(server)) return;
    MF.beginAuthorize().catch(showError);
  }

  function logout() {
    MF.logout();
    location.reload(); // also clears posts and follow marks from the page
  }

  function showLoggedOut() {
    mount.replaceChildren(button("auth.login", "Log in with Mastodon", login));
  }

  function showLoggedIn(account) {
    var profile = document.createElement(account ? "a" : "span");
    if (account) {
      profile.className = "usa-link";
      profile.href = account.url;
      if (account.avatar) {
        var avatar = document.createElement("img");
        avatar.src = account.avatar;
        avatar.alt = "";
        avatar.width = avatar.height = 32;
        profile.append(avatar);
      }
    }
    profile.append(account ? account.display_name || account.username : MF.getInstance());
    mount.replaceChildren(profile, button("auth.logout", "Log out", logout));
  }

  function showError(error) {
    showLoggedOut();
    var message = document.createElement("span");
    message.setAttribute("role", "alert");
    I18n.set(message, "auth.failed", "Login failed: {error}", { error: error.message });
    mount.prepend(message);
  }

  async function start() {
    try {
      await MF.handleCallback();
    } catch (error) {
      showError(error);
      return;
    }
    if (!MF.isConnected()) return showLoggedOut();
    try {
      showLoggedIn(await MF.verifyCredentials());
    } catch (error) {
      // Only a 401 means the login is over. Otherwise the server is just busy.
      if (error.status !== 401) return showLoggedIn(null);
      MF.logout();
      showLoggedOut();
    }
  }

  start();
})();
