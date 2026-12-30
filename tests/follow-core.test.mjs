import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../themes/simple-pages/static/js/follow-core.js", import.meta.url), "utf8");

function storage() {
  const methods = {
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = String(value); },
    removeItem(key) { delete this[key]; },
  };
  return Object.create(methods);
}

/* One browser tab: load() runs the script as a new page of it would. */
function tab(api) {
  const localStorage = storage();
  const sessionStorage = storage();
  const location = new URL("https://site.test/youtuberfinder/");
  const requests = [];
  const load = () => {
    const window = {};
    vm.runInNewContext(source, {
      window, location, document: { title: "Follow" }, sessionStorage, localStorage,
      history: { replaceState(state, title, url) { location.href = url; } },
      crypto, btoa, TextEncoder, FormData, URL, URLSearchParams,
      async fetch(url) {
        requests.push(url);
        const path = url.replace("https://example.test", "");
        if (path === "/api/v1/apps") return Response.json({ client_id: "id", client_secret: "secret" });
        if (path === "/oauth/token") return Response.json({ access_token: "token" });
        return api(path);
      },
    });
    return window.MastodonFollow;
  };
  const login = async (pending) => {
    const page = load();
    page.setInstance("example.test");
    await page.beginAuthorize(pending);
    const state = location.searchParams.get("state");
    assert.ok(state);
    location.href = "https://site.test/youtuberfinder/?code=test&state=" + state;
    return load();
  };
  return { localStorage, sessionStorage, location, requests, load, login };
}

test("OAuth credentials stay in the current tab and logout removes them", async () => {
  const browser = tab();
  const appKey = "mf-pack:example.test:app";
  browser.localStorage.setItem(appKey, "legacy");
  browser.localStorage.setItem("other:app", "keep");
  const page = await browser.login();
  assert.equal(await page.handleCallback(), true);
  assert.equal(browser.load().isConnected(), true);
  assert.equal(JSON.parse(browser.sessionStorage.getItem(appKey)).client_secret, "secret");
  assert.deepEqual(Object.keys(browser.localStorage), ["other:app"]);
  page.logout();
  assert.equal(browser.load().isConnected(), false);
  assert.deepEqual(Object.keys(browser.sessionStorage), []);
});

test("scripts that finish a login together share one token exchange", async () => {
  const browser = tab();
  const page = await browser.login("jon@good.example");
  await Promise.all([page.handleCallback(), page.handleCallback(), page.handleCallback()]);
  assert.equal(browser.requests.filter((url) => url.endsWith("/oauth/token")).length, 1);
  assert.equal(page.getPendingFollow(), "jon@good.example");
  assert.equal(browser.location.search, "");
});

test("a refused login is reported and forgets the pending follow", async () => {
  const browser = tab();
  await browser.login("jon@good.example");
  browser.location.href = "https://site.test/youtuberfinder/?error=access_denied";
  const page = browser.load();
  await assert.rejects(page.handleCallback(), /access_denied/);
  assert.equal(page.getPendingFollow(), "");
  assert.equal(browser.location.search, "");
});

test("only the exact account is accepted", async () => {
  let accounts;
  const browser = tab(() => Response.json({ accounts }));
  const page = await browser.login();
  await page.handleCallback();
  accounts = [{ id: "1", acct: "jonathan@evil.example", url: "https://evil.example/@jonathan" }];
  await assert.rejects(page.resolveAccount("jon@good.example"), /not found/);
  accounts.push({ id: "2", acct: "Jon@good.example" });
  assert.equal((await page.resolveAccount("jon@good.example")).id, "2");
  accounts = [{ id: "3", acct: "jon" }]; // an account on the visitor's own server
  assert.equal((await page.resolveAccount("jon@example.test")).id, "3");
  await assert.rejects(page.resolveAccount("jon@good.example"), /not found/);
});

test("follow marks come from the visitor's list, without a search per creator", async () => {
  const browser = tab((path) => {
    if (path.endsWith("/verify_credentials")) return Response.json({ id: "7" });
    if (path.includes("max_id=")) return Response.json([{ acct: "local" }]);
    return Response.json([{ acct: "Ann@a.example" }], {
      headers: { Link: '<https://example.test/api/v1/accounts/7/following?limit=80&max_id=9>; rel="next", <https://example.test/x?min_id=1>; rel="prev"' },
    });
  });
  const page = await browser.login();
  await page.handleCallback();
  const wanted = ["ann@a.example", "bob@b.example", "local@example.test"];
  assert.deepEqual([...await page.alreadyFollowing(wanted)], ["ann@a.example", "local@example.test"]);
  const count = browser.requests.length;
  await browser.load().alreadyFollowing(wanted); // the next page uses the saved list
  assert.equal(browser.requests.length, count);
  assert.ok(!browser.requests.some((url) => url.includes("/search")));
});

test("errors carry the HTTP status", async () => {
  const browser = tab(() => Response.json({ error: "Too many requests" }, { status: 429 }));
  const page = await browser.login();
  await page.handleCallback();
  await assert.rejects(page.verifyCredentials(), (error) => error.status === 429);
});

test("a server can be given as an address or a handle", () => {
  const page = tab().load();
  for (const text of ["example.org", " https://example.org/@me ", "@me@example.org", "me@example.org"]) {
    assert.equal(page.normalizeInstance(text), "example.org");
  }
  assert.equal(page.normalizeInstance("not a server"), "");
});
