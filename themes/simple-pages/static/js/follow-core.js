/* ================================================================
   YouTubers on Mastodon — shared follow core
   ----------------------------------------------------------------
   One implementation of the Mastodon PKCE OAuth + resolve + follow
   flow, used by the /mastodon-follow/ tool, the "Follow" buttons on
   topic and creator pages, and the login in the header.

   Security model:
   • PKCE: a random code_verifier (sessionStorage, transient) is
     hashed to a code_challenge for the authorize request, protecting
     the authorization code in transit.
   • The app's client_id + client_secret are cached per-instance in
     sessionStorage. Mastodon's /oauth/token requires the secret even
     with PKCE (it has no secret-less public clients); omitting it
     returns 401 invalid_client. These are app credentials, not the
     user's password. localStorage is off limits for secrets: every
     project on this github.io origin can read it.
   • The access token lives ONLY in sessionStorage — per browser tab.
     It survives navigation. Other projects on the same origin in
     this tab can also access it, so sign out when finished.

   "Connect in place" model:
   • Every page that loads this script can start the OAuth flow with
     redirect_uri = the current page. When a Follow is requested while
     no token exists, the target account is stashed as a "pending
     follow" in sessionStorage, OAuth runs, the browser returns to the
     SAME page, and follow-inline.js completes the follow.
   • Several scripts on a page wait for handleCallback(). The code in
     the URL works only once, so they all share one exchange.
================================================================ */
(function (global) {
  "use strict";

  var APP_NAME = "YouTubers on Mastodon Follow Pack";
  var APP_WEBSITE = "https://matthewdeanmartin.github.io/youtuberfinder/";
  var DEFAULT_SCOPES = "profile read:accounts read:search read:statuses read:follows write:follows";

  /* ── Instance (kept in memory + sessionStorage, no DOM dependency) ── */
  var INSTANCE_KEY = "mf-pack:lastInstance";
  var _instance = "";

  /* The server name in "server", "https://server/@me", "me@server" or
     "@me@server". Returns "" if there is none. */
  function normalizeInstance(raw) {
    var text = (raw || "").trim().replace(/^https?:\/\//i, "").split("/")[0].split("@").pop();
    try { return text ? new URL("https://" + text).host : ""; } catch { return ""; }
  }
  function setInstance(raw) {
    _instance = normalizeInstance(raw);
    if (_instance) sessionStorage.setItem(INSTANCE_KEY, _instance);
    return _instance;
  }
  function getInstance() {
    if (!_instance) _instance = normalizeInstance(sessionStorage.getItem(INSTANCE_KEY) || "");
    return _instance;
  }
  function instanceBase() {
    var inst = getInstance();
    if (!inst) throw new Error("No Mastodon instance set.");
    return "https://" + inst;
  }

  function redirectUri() {
    return location.origin + location.pathname;
  }

  /* ── Storage ─────────────────────────────────────────────────── */
  function appKey(inst) { return "mf-pack:" + inst + ":app"; }

  // Older versions kept app credentials in localStorage. Remove them.
  try {
    localStorage.removeItem(INSTANCE_KEY);
    Object.keys(localStorage).forEach(function (key) {
      if (/^mf-pack:.+:app$/.test(key)) localStorage.removeItem(key);
    });
  } catch { /* storage blocked; nothing to clean */ }

  function getApp(inst) {
    var raw = sessionStorage.getItem(appKey(inst));
    return raw ? JSON.parse(raw) : null;
  }
  function setApp(inst, app) {
    sessionStorage.setItem(appKey(inst), JSON.stringify(app));
  }

  function getToken() {
    var inst = getInstance();
    var raw = inst ? sessionStorage.getItem("mf-pack:" + inst + ":token") : null;
    return raw ? JSON.parse(raw) : null;
  }
  function setToken(inst, tokenObj) {
    sessionStorage.setItem("mf-pack:" + inst + ":token", JSON.stringify(tokenObj));
  }
  function clearToken(inst) {
    sessionStorage.removeItem("mf-pack:" + inst + ":token");
    sessionStorage.removeItem(followingKey(inst));
  }

  function followingKey(inst) { return "mf-pack:" + inst + ":following"; }

  function getVerifier() { return sessionStorage.getItem("mf-pack:pkce:verifier"); }
  function setVerifier(v) { sessionStorage.setItem("mf-pack:pkce:verifier", v); }
  function clearVerifier() { sessionStorage.removeItem("mf-pack:pkce:verifier"); }
  function getOAuthState() { return sessionStorage.getItem("mf-pack:pkce:state"); }
  function setOAuthState(s) { sessionStorage.setItem("mf-pack:pkce:state", s); }
  function clearOAuthState() { sessionStorage.removeItem("mf-pack:pkce:state"); }

  // Pending follow: the account to auto-follow after a connect-in-place hop.
  function getPendingFollow() { return sessionStorage.getItem("mf-pack:pendingFollow") || ""; }
  function setPendingFollow(acct) { sessionStorage.setItem("mf-pack:pendingFollow", acct); }
  function clearPendingFollow() { sessionStorage.removeItem("mf-pack:pendingFollow"); }

  function isConnected() { return !!getToken(); }

  /* ── PKCE helpers ────────────────────────────────────────────── */
  function generateVerifier() {
    var arr = new Uint8Array(64);
    crypto.getRandomValues(arr);
    return btoa(String.fromCharCode.apply(null, arr))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  }
  async function sha256Base64Url(plain) {
    var data = new TextEncoder().encode(plain);
    var hash = await crypto.subtle.digest("SHA-256", data);
    return btoa(String.fromCharCode.apply(null, new Uint8Array(hash)))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  }

  /* ── API fetch ───────────────────────────────────────────────── */
  /* Errors carry the HTTP status, so callers can tell a revoked login (401)
     or a rate limit (429) from a passing problem. */
  async function apiRequest(path, options) {
    var res = await fetch(instanceBase() + path, options);
    var text = await res.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      var detail = data && data.error ? data.error_description || data.error : res.statusText;
      var error = new Error(res.status + " " + detail);
      error.status = res.status;
      throw error;
    }
    return { data: data, link: res.headers.get("Link") || "" };
  }
  async function apiFetch(path, options) {
    return (await apiRequest(path, options)).data;
  }

  /* ── App registration ────────────────────────────────────────── */
  async function ensureAppRegistered(inst) {
    var cached = getApp(inst);
    // Re-use the cached registration only when both the redirect_uri AND the
    // scopes match. If DEFAULT_SCOPES has grown (e.g. read:statuses was added),
    // the old app can't grant the new scope, so we must re-register.
    if (
      cached &&
      cached.client_id &&
      cached.client_secret &&
      cached.redirect_uri === redirectUri() &&
      cached.scopes === DEFAULT_SCOPES
    ) {
      return cached;
    }
    var body = new FormData();
    body.set("client_name", APP_NAME);
    body.set("redirect_uris", redirectUri());
    body.set("scopes", DEFAULT_SCOPES);
    body.set("website", APP_WEBSITE);
    var app = await apiFetch("/api/v1/apps", { method: "POST", body: body });
    var record = {
      client_id: app.client_id,
      client_secret: app.client_secret,
      redirect_uri: redirectUri(),
      scopes: DEFAULT_SCOPES,
    };
    setApp(inst, record);
    return record;
  }

  /* ── Authorize (leaves the page) ─────────────────────────────── */
  /* pendingAcct: an account to follow as soon as the visitor is back. */
  async function beginAuthorize(pendingAcct) {
    var inst = getInstance();
    if (!inst) throw new Error("Set an instance first.");
    var app = await ensureAppRegistered(inst);
    var verifier = generateVerifier();
    var challenge = await sha256Base64Url(verifier);
    var state = crypto.randomUUID();
    setVerifier(verifier);
    setOAuthState(state);
    if (pendingAcct) setPendingFollow(pendingAcct);
    else clearPendingFollow(); // left over from a login that was abandoned
    var params = new URLSearchParams({
      response_type: "code",
      client_id: app.client_id,
      redirect_uri: redirectUri(),
      scope: DEFAULT_SCOPES,
      state: state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    location.href = "https://" + inst + "/oauth/authorize?" + params;
  }

  /* ── Handle the OAuth callback (exchange code for token) ─────── */
  var callback = null;
  function handleCallback() {
    if (!callback) {
      callback = exchangeCode().catch(function (error) {
        clearPendingFollow();
        throw error;
      });
    }
    return callback;
  }

  async function exchangeCode() {
    var query = new URL(location.href).searchParams;
    var code = query.get("code");
    var denied = query.get("error");
    if (!code && !denied) return false;

    // The code works once. Without it in the address, a reload does no harm.
    history.replaceState({}, document.title, redirectUri());
    if (denied) {
      clearVerifier(); clearOAuthState();
      throw new Error(query.get("error_description") || denied);
    }

    var inst = getInstance();
    var expectedState = getOAuthState();
    var returnedState = query.get("state");
    if (!expectedState || returnedState !== expectedState) {
      clearVerifier(); clearOAuthState();
      throw new Error("This login was not started in this tab. Please log in again.");
    }
    var verifier = getVerifier();
    if (!verifier) throw new Error("PKCE verifier missing from session. Please connect again.");
    var app = getApp(inst);
    if (!app || !app.client_id || !app.client_secret) {
      throw new Error("No app registration found. Please connect again.");
    }

    var body = new URLSearchParams({
      grant_type: "authorization_code",
      code: code,
      client_id: app.client_id,
      client_secret: app.client_secret,
      redirect_uri: redirectUri(),
      scope: DEFAULT_SCOPES,
      code_verifier: verifier,
    });
    var token = await apiFetch("/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body,
    });
    setToken(inst, {
      access_token: token.access_token,
      token_type: token.token_type,
      scope: token.scope,
      created_at: new Date().toISOString(),
    });
    clearVerifier();
    clearOAuthState();
    return true;
  }

  function authHeaders() {
    var token = getToken();
    if (!token || !token.access_token) throw new Error("Not connected.");
    return { Authorization: "Bearer " + token.access_token };
  }

  var me = null;
  function verifyCredentials() {
    if (!me) {
      me = apiFetch("/api/v1/accounts/verify_credentials", { headers: authHeaders() });
      me.catch(function () { me = null; }); // ask again next time
    }
    return me;
  }

  /* ── Resolve & follow ────────────────────────────────────────── */
  /* Servers leave the domain off their own accounts. */
  function fullHandle(acct) {
    return (acct.includes("@") ? acct : acct + "@" + getInstance()).toLowerCase();
  }

  /* Whether an account from the API is the wanted user@domain. A server can run
     at a subdomain of the domain in its handles: fedi.example.org for
     @me@example.org. That matters only for accounts on the visitor's server. */
  function isSameAccount(handle, wanted) {
    wanted = wanted.toLowerCase();
    if (handle === wanted) return true;
    var domain = wanted.split("@")[1];
    return handle === wanted.split("@")[0] + "@" + getInstance() && getInstance().endsWith("." + domain);
  }

  async function resolveAccount(acct) {
    var params = new URLSearchParams({ q: "@" + acct, type: "accounts", resolve: "true", limit: "5" });
    var result = await apiFetch("/api/v2/search?" + params, { headers: authHeaders() });
    var found = (result.accounts || []).find(function (account) {
      return isSameAccount(fullHandle(account.acct), acct);
    });
    if (!found) throw new Error("@" + acct + " was not found on " + getInstance());
    return found;
  }

  async function accountStatuses(id, opts) {
    opts = opts || {};
    var params = new URLSearchParams({
      limit: String(opts.limit || 10),
      exclude_replies: "true",
      exclude_reblogs: "true",
    });
    return apiFetch(
      "/api/v1/accounts/" + encodeURIComponent(id) + "/statuses?" + params,
      { headers: authHeaders() }
    );
  }

  async function followAccountId(id) {
    return apiFetch("/api/v1/accounts/" + encodeURIComponent(id) + "/follow", {
      method: "POST",
      headers: authHeaders(),
    });
  }

  async function getRelationship(id) {
    var params = new URLSearchParams();
    params.append("id[]", id);
    var rels = await apiFetch("/api/v1/accounts/relationships?" + params, { headers: authHeaders() });
    return rels[0] || null;
  }

  /* Everyone the visitor follows, as full handles. Reading this list takes one
     request per 80 accounts, however many creators are on the page. It is kept
     for a few minutes, so that moving between pages costs nothing. */
  var FOLLOWING_MAX_AGE = 10 * 60 * 1000;
  var FOLLOWING_MAX_PAGES = 50;

  function cachedFollowing() {
    var saved = JSON.parse(sessionStorage.getItem(followingKey(getInstance())) || "null");
    return saved && Date.now() - saved.time < FOLLOWING_MAX_AGE ? saved : null;
  }

  async function loadFollowing() {
    var saved = cachedFollowing();
    if (saved) return saved.handles;
    var account = await verifyCredentials();
    var handles = [];
    var next = "";
    for (var page = 0; page < FOLLOWING_MAX_PAGES; page++) {
      var result = await apiRequest(
        "/api/v1/accounts/" + encodeURIComponent(account.id) + "/following?limit=80" + next,
        { headers: authHeaders() }
      );
      result.data.forEach(function (item) { handles.push(fullHandle(item.acct)); });
      var older = result.link.match(/[?&]max_id=([^&>]+)[^>]*>;\s*rel="next"/);
      if (!older) break;
      next = "&max_id=" + older[1];
    }
    sessionStorage.setItem(followingKey(getInstance()), JSON.stringify({ time: Date.now(), handles: handles }));
    return handles;
  }

  function rememberFollowing(acct) {
    var saved = cachedFollowing();
    if (!saved) return;
    saved.handles.push(acct.toLowerCase());
    sessionStorage.setItem(followingKey(getInstance()), JSON.stringify(saved));
  }

  /* The handles in `accts` that the visitor already follows. */
  async function alreadyFollowing(accts) {
    var known = new Set(await loadFollowing());
    var instance = getInstance();
    return accts.filter(function (acct) {
      return known.has(acct.toLowerCase()) ||
        isSameAccount(acct.toLowerCase().split("@")[0] + "@" + instance, acct) &&
        known.has(acct.toLowerCase().split("@")[0] + "@" + instance);
    });
  }

  /* Follow a handle. Returns "following", "requested" or "already". */
  async function follow(acct) {
    var account = await resolveAccount(acct);
    var before = await getRelationship(account.id);
    if (before && before.following) {
      rememberFollowing(acct);
      return "already";
    }
    if (before && before.requested) return "requested";
    var after = await followAccountId(account.id);
    if (after.following) {
      rememberFollowing(acct);
      return "following";
    }
    if (after.requested) return "requested";
    throw new Error("The server did not confirm the follow");
  }

  function logout() {
    var inst = getInstance();
    me = null;
    if (!inst) return;
    clearToken(inst);
    clearVerifier();
    clearOAuthState();
    clearPendingFollow();
    sessionStorage.removeItem(appKey(inst));
    sessionStorage.removeItem(INSTANCE_KEY);
    _instance = "";
  }

  /* ── Public API ──────────────────────────────────────────────── */
  global.MastodonFollow = {
    normalizeInstance: normalizeInstance,
    setInstance: setInstance,
    getInstance: getInstance,
    isConnected: isConnected,
    beginAuthorize: beginAuthorize,
    handleCallback: handleCallback,
    verifyCredentials: verifyCredentials,
    resolveAccount: resolveAccount,
    accountStatuses: accountStatuses,
    follow: follow,
    alreadyFollowing: alreadyFollowing,
    getPendingFollow: getPendingFollow,
    clearPendingFollow: clearPendingFollow,
    logout: logout,
  };
})(window);
