// Compile USWDS and the site's own styles, and copy the fonts and icons they use.
// To take a USWDS update: npm update @uswds/uswds && just build
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { compile } from "sass";

const uswds = "node_modules/@uswds/uswds";
const theme = "themes/simple-pages";
const { version } = JSON.parse(readFileSync(join(uswds, "package.json"), "utf8"));

rmSync(join(theme, "static/uswds"), { recursive: true, force: true });
mkdirSync(join(theme, "static/css"), { recursive: true });
const assets = new Set();
for (const name of ["uswds", "site"]) {
  let { css } = compile(join(theme, "scss", `${name}.scss`), {
    loadPaths: [join(uswds, "packages")],
    quietDeps: true,
    style: "compressed",
  });
  // Every browser this site supports reads woff2.
  css = css.replace(/,url\([^)]*\.(?:woff|ttf)\)\s*format\([^)]*\)/g, "");
  for (const [, file] of css.matchAll(/url\(["']?\.\.\/uswds\/([^"')]+)["']?\)/g)) assets.add(file);
  writeFileSync(join(theme, "static/css", `${name}.css`), css);
}
for (const file of assets) {
  const target = join(theme, "static/uswds", file);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(uswds, "dist", file), target);
}
console.log(`USWDS ${version}: 2 stylesheets, ${assets.size} fonts and icons.`);
