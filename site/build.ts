// The docs site: the README, the reference files beside it, docs/*.md and the examples, each a page of plain HTML, for
// GitHub Pages, which serves files and nothing else.
//
//   bun site/build.ts [--pages <the address the site is served at, ending in />]
//
// It runs the documents in examples/, so it runs this repository's code.

import { existsSync } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { examplesPage, readExample, type Example } from "./examples.ts";
import { DOCS_SITE, EXAMPLES, NOT_FOUND, brokenLinks, fileOf, llmsText, pageHtml, pageOrder, renderPage, sitemap } from "./pages.ts";
import { runInTerminal } from "./terminal.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, "site", "build");
/** Markdown that stays at the root, where the npm package and links from outside have it. */
const ROOT_PAGES = ["README.md", "GRAMMAR.md", "STYLE.md", "SECURITY.md"];

const [flag, site = DOCS_SITE, ...extra] = process.argv.slice(2);
if ((flag && flag !== "--pages") || extra.length > 0 || !URL.canParse(site) || !site.endsWith("/")) {
  console.error("bun site/build.ts [--pages <the address the site is served at, ending in />]");
  process.exit(2);
}

/** Runs every example, all at once: a run spends most of its time waiting on one mutant after another. */
async function runExamples(): Promise<Example[]> {
  const paths = (await readdir(join(ROOT, "examples"))).filter(name => name.endsWith(".lld.md")).sort();
  return Promise.all(paths.map(async name => {
    const example = await readExample(ROOT, `examples/${name}`, path => runInTerminal(["run", path], ROOT));
    if (example.printed.exitCode !== 0) throw new Error(`${name} did not pass:\n${example.printed.output}`);
    return example;
  }));
}

const docs = await readdir(join(ROOT, "docs"));
const readme = await Bun.file(join(ROOT, "README.md")).text();
const sources = pageOrder(readme, [
  ...ROOT_PAGES, EXAMPLES, ...docs.filter(name => name.endsWith(".md")).map(name => `docs/${name}`),
]);
const examples = examplesPage(await runExamples());
const pages = await Promise.all(sources.map(async source =>
  source === EXAMPLES ? examples : renderPage(source, await Bun.file(join(ROOT, source)).text(), sources, docs)));

const html = new Map([...pages, NOT_FOUND].map(page => [fileOf(page.route), pageHtml(site, page, pages)]));
const assets = new Map([
  ...["style.css", "favicon.svg"].map(name => [name, join(ROOT, "site", name)] as const),
  ...docs.filter(name => !name.endsWith(".md")).map(name => [name, join(ROOT, "docs", name)] as const),
]);

const broken = brokenLinks(html, new Set(assets.keys()), path => existsSync(join(ROOT, path)));
if (broken.length > 0) {
  console.error(`Links that go nowhere:\n${broken.map(link => `  ${link}`).join("\n")}`);
  process.exit(1);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const [name, text] of html) await Bun.write(join(OUT, name), text);
for (const [name, path] of assets) await Bun.write(join(OUT, name), Bun.file(path));
await Bun.write(join(OUT, "sitemap.xml"), sitemap(site, pages));
await Bun.write(join(OUT, "llms.txt"), llmsText(site, pages));

console.log(`Wrote ${pages.length} pages for ${site} into ${relative(process.cwd(), OUT)}`);
