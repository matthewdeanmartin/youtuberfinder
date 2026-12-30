// Check one page of each kind over HTTP, with its styles and scripts.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { glob } from "glob";
import pa11y from "pa11y";

const siteDir = resolve(process.argv[2] ?? "output");
// A production build links to its public address. Serve those links from here.
const production = "https://matthewdeanmartin.github.io/youtuberfinder";
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml" };

const server = createServer(async (request, response) => {
  let path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
  if (path.endsWith("/")) path += "index.html";
  const file = join(siteDir, path);
  try {
    if (!file.startsWith(siteDir + sep)) throw new Error("outside the site");
    let body = await readFile(file);
    if (extname(file) === ".html") body = body.toString("utf8").replaceAll(production, "");
    response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const base = `http://127.0.0.1:${server.address().port}`;

// Creator pages share one template: take one with videos and one without.
const creators = (await glob("creator/*/index.html", { cwd: siteDir, posix: true })).sort();
let withVideos, without;
for (const page of creators) {
  if ((await readFile(join(siteDir, page), "utf8")).includes("data-video-id")) withVideos ??= page;
  else without ??= page;
  if (withVideos && without) break;
}
const pages = [...(await glob(["index.html", "*/index.html"], { cwd: siteDir, posix: true })), withVideos, without]
  .filter(Boolean)
  .sort();

// Chrome that is already installed (GitHub's runners have it), else puppeteer's.
const executablePath = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((path) => path && existsSync(path));

let failed = 0;
for (const page of pages) {
  const { issues } = await pa11y(`${base}/${page.replace(/index\.html$/, "")}`, {
    standard: "WCAG2AA",
    timeout: 60000,
    wait: 500,
    chromeLaunchConfig: { executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage", "--lang=en-US"] },
  });
  for (const issue of issues.filter(({ type }) => type === "error")) {
    failed += 1;
    console.error(`${page}: ${issue.code}\n  ${issue.message}\n  ${issue.selector}`);
  }
}
server.close();
if (failed || !pages.length) {
  console.error(`Accessibility check failed: ${failed} errors on ${pages.length} pages.`);
  process.exit(1);
}
console.log(`Accessibility check passed (${pages.length} pages, one of each kind).`);
