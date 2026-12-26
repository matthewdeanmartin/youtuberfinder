import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

function storage() {
  const methods = {
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
  };
  return Object.create(methods);
}

test("OAuth credentials stay in the current tab and logout removes them", async () => {
  const source = readFileSync(new URL("../static/mastodon-follow/follow-core.js", import.meta.url), "utf8");
  const localStorage = storage();
  const sessionStorage = storage();
  const appKey = "mf-pack:example.test:app";
  localStorage.setItem(appKey, "legacy");
  localStorage.setItem("other:app", "keep");
  const location = new URL("https://site.test/youtuberfinder/");
  const load = () => {
    const window = {};
    vm.runInNewContext(source, {
      window, location, document: { title: "Follow" }, sessionStorage, localStorage, history: { replaceState() {} },
      crypto, btoa, TextEncoder, FormData, URL, URLSearchParams,
      async fetch(url) {
        if (url === "https://example.test/api/v1/apps") {
          return Response.json({ client_id: "id", client_secret: "secret" });
        }
        assert.equal(url, "https://example.test/oauth/token");
        return Response.json({ access_token: "token" });
      },
    });
    return window.MastodonFollow;
  };
  const start = load();
  assert.equal(localStorage.getItem(appKey), null);
  start.setInstance("example.test");
  await start.beginAuthorize();
  const state = location.searchParams.get("state");
  assert.ok(state);
  location.href = "https://site.test/youtuberfinder/?code=test&state=" + state;
  const callback = load();
  assert.equal(await callback.handleCallback(), true);
  assert.equal(load().isConnected(), true);
  assert.equal(callback.getApp("example.test").client_secret, "secret");
  assert.deepEqual(Object.keys(localStorage), ["other:app"]);
  callback.logout();
  assert.equal(load().isConnected(), false);
  assert.equal(sessionStorage.getItem(appKey), null);
});
