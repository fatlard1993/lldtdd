// Markdown to the site's pages. Nothing here reads or writes a file; build.ts does.

import { Marked, type Token, type Tokens } from "marked";
import { documentHtml, escapeHtml } from "./terminal.ts";

export const REPOSITORY = "https://github.com/fatlard1993/lldtdd";

/** Where the site is served; the README's button to it is left off the site itself. */
export const DOCS_SITE = "https://fatlard1993.github.io/lldtdd/";

/** The examples folder, which is a page of its own on the site: see examples.ts. */
export const EXAMPLES = "examples";

export const PREVIEW_IMAGE = "run.png";

const TAGLINE = "lldtdd: design documents that run";
const PICTURE = /^docs\/([^/]+\.(?:png|jpe?g|gif|svg|webp))$/i;

export interface Section { id: string; title: string }

export interface Page {
  route: string;
  title: string;
  description: string;
  html: string;
  /** Its second-level headings, listed under it in the navigation. */
  sections: Section[];
}

/** README.md is the home page; any other file is named for itself: docs/states.md is `states`, GRAMMAR.md `grammar`. */
export const routeOf = (source: string) =>
  source === "README.md" ? "" : source.replace(/^docs\//, "").replace(/\.md$/, "").toLowerCase();

export const fileOf = (route: string) => `${route || "index"}.html`;

/** A link as written in `source`, as a path from the repository's root: `x.md` in docs/ is docs/x.md. */
function repositoryPath(source: string, href: string): string {
  const parts = source.split("/").slice(0, -1);
  for (const part of href.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/**
 * Where a link in `source` goes on the site: a page by its route, an example by its place on the examples page, a
 * picture in docs/ by its name beside the pages, and any other file of the repository on GitHub. An address or an
 * anchor stays as it is.
 */
export function siteHref(source: string, href: string, sources: string[]): string {
  if (!href || /^[a-z][a-z0-9+.-]*:|^\/\/|^#/i.test(href)) return href;

  const [path, anchor] = href.split("#");
  const target = repositoryPath(source, path);
  const hash = anchor === undefined ? "" : `#${anchor}`;
  const example = target.match(/^examples\/(\w+)\.lld\.md$/);

  if (sources.includes(target)) return `${routeOf(target) || "./"}${hash}`;
  if (example && sources.includes(EXAMPLES)) return `${EXAMPLES}#${example[1].toLowerCase()}`;
  if (PICTURE.test(target)) return target.replace(PICTURE, "$1");
  return `${REPOSITORY}/blob/main/${target}${hash}`;
}

/** A heading's anchor as GitHub writes it, so a link to one works in both places. */
export const slugOf = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");

const plainText = (html: string) =>
  html.replace(/<[^>]*>/g, "")
    .replaceAll("&quot;", '"').replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** The first paragraph, cut at the last sentence that fits in 300 characters. */
function describe(text: string): string {
  if (text.length <= 300) return text;
  const cut = text.slice(0, 300);
  const end = cut.lastIndexOf(". ");
  return end > 0 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}...`;
}

/** The name of a picture's narrow version, taken for a phone. */
export const narrowName = (picture: string) => picture.replace(/\.png$/, "-narrow.png");

/** One markdown file as a page of the site. `pictures` are the names in docs/, to find which have a narrow version. */
export function renderPage(source: string, markdown: string, sources: string[], pictures: string[] = []): Page {
  const sections: Section[] = [];
  const slugs = new Map<string, number>();

  const marked = new Marked({
    gfm: true,
    renderer: {
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        const title = plainText(inner);
        const slug = slugOf(title);
        const seen = slugs.get(slug) ?? 0;
        const id = seen ? `${slug}-${seen}` : slug;
        slugs.set(slug, seen + 1);
        if (depth === 2) sections.push({ id, title });
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
      },
      // Pressing a picture opens it full size
      image({ href, text }) {
        const src = escapeHtml(href);
        const narrow = pictures.includes(narrowName(href)) && narrowName(href) !== href
          ? `<source media="(max-width: 760px)" srcset="${escapeHtml(narrowName(href))}">` : "";
        return `<a class="picture" href="${src}"><picture>${narrow}<img src="${src}" alt="${escapeHtml(text)}"></picture></a>`;
      },
      // A document's lines are prose, so its blocks wrap. Any other code is left to marked, and scrolls
      code: ({ text, lang }) => lang === "markdown" ? `${documentHtml(text)}\n` : false,
      // A flag or a short call stays in one piece rather than breaking at its hyphens
      codespan: ({ text }) => `<code${text.length <= 30 ? ' class="whole"' : ""}>${escapeHtml(text)}</code>`,
      table(token) {
        const cells = (row: Tokens.TableCell[], tag: string) =>
          `<tr>${row.map(cell => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join("")}</tr>`;
        return `<div class="table"><table><thead>${cells(token.header, "th")}</thead><tbody>${token.rows.map(row => cells(row, "td")).join("")}</tbody></table></div>\n`;
      },
    },
  });

  const read = marked.lexer(markdown);
  const tokens = Object.assign(
    read.filter(token => !(token.type === "html" && token.text.includes(`href="${DOCS_SITE}"`))),
    { links: read.links },
  );
  marked.walkTokens(tokens, (token: Token) => {
    if (token.type === "link" || token.type === "image") token.href = siteHref(source, token.href, sources);
  });

  const inline = (token?: Token) =>
    token && "tokens" in token ? plainText(marked.Parser.parseInline(token.tokens ?? [])).trim() : "";
  const heading = tokens.find(token => token.type === "heading" && token.depth === 1);
  const paragraph = tokens.filter(token => token.type === "paragraph").map(inline).find(Boolean);

  return {
    route: routeOf(source),
    title: inline(heading) || routeOf(source),
    description: describe((paragraph ?? "").replace(/\s+/g, " ")),
    html: marked.parser(tokens),
    sections,
  };
}

/** The pages in the order the README's Learn more names them, then any it leaves out, A to Z. */
export function pageOrder(readme: string, sources: string[]): string[] {
  const learnMore = readme.split(/^## Learn more$/m)[1]?.split(/^## /m)[0] ?? "";
  const named = [...learnMore.matchAll(/\]\(([^)#\s]+)/g)]
    .map(([, path]) => repositoryPath("README.md", path))
    .filter(path => sources.includes(path));
  return [...new Set(["README.md", ...named, ...[...sources].sort()])];
}

/** 404.html, which Pages answers every address that has no page with. */
export const NOT_FOUND: Page = {
  route: "404",
  title: "Not found",
  description: "There is no page of the lldtdd docs at this address.",
  html: '<h1>Not found</h1>\n<p>There is no page of the lldtdd docs at this address. <a href="./">The overview</a> links to every page.</p>\n',
  sections: [],
};

function navigation(current: Page, pages: Page[]): string {
  return pages.map(page => {
    const href = page.route || "./";
    const title = escapeHtml(page.route ? page.title : "Overview");
    if (page !== current) return `<a href="${href}">${title}</a>`;
    const sections = page.sections.map(({ id, title }) => `<a class="section" href="#${id}">${escapeHtml(title)}</a>`);
    return [`<a href="${href}" aria-current="page">${title}</a>`, ...sections].join("\n");
  }).join("\n");
}

/** One page's whole HTML file, for a site served at `site`. */
export function pageHtml(site: string, page: Page, pages: Page[]): string {
  const missing = page === NOT_FOUND;
  const title = page.route ? `${page.title} - lldtdd` : TAGLINE;
  const address = new URL(page.route, site).href;
  const tags = {
    "og:site_name": "lldtdd",
    "og:type": "website",
    "og:url": address,
    "og:title": title,
    "og:description": page.description,
    "og:image": new URL(PREVIEW_IMAGE, site).href,
  };

  // Every page sits in one folder, so plain relative links resolve wherever the site is served, and #anchors stay on
  // their own page. 404.html answers at any depth, so it alone needs a base.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
${missing ? `<base href="${escapeHtml(new URL(site).pathname)}">` : `<link rel="canonical" href="${escapeHtml(address)}">`}
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${escapeHtml(page.description)}">
<meta name="theme-color" content="#2f7d4f">
${Object.entries(tags).map(([property, content]) => `<meta property="${property}" content="${escapeHtml(content)}">`).join("\n")}
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="favicon.svg">
<link rel="stylesheet" href="style.css">
<script src="https://fatlard1993.github.io/bar.js"></script>
</head>
<body>
<header>
<a class="home" href="./"><img src="favicon.svg" alt="">lldtdd</a>
<a href="${REPOSITORY}">Source on GitHub</a>
</header>
<div class="body">
<nav aria-label="Pages">
${navigation(page, pages)}
</nav>
<main>
${page.html}</main>
</div>
<footer><a href="https://fatlard1993.github.io/">More from fatlard1993</a></footer>
</body>
</html>
`;
}

export const sitemap = (site: string, pages: Page[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(page => `<url><loc>${escapeHtml(new URL(page.route, site).href)}</loc></url>`).join("\n")}
</urlset>
`;

/** llms.txt: what lldtdd is, and each page with what it covers, for a language model's tools. */
export function llmsText(site: string, pages: Page[]): string {
  const [home, ...rest] = pages;
  return `# lldtdd

> ${home.description}

## Docs

${rest.map(page => `- [${page.title}](${new URL(page.route, site).href}): ${page.description}`).join("\n")}

## Optional

- [The source](${REPOSITORY})
`;
}

/**
 * Every link in the built pages that goes nowhere: to a file the site doesn't have, a heading its page doesn't have, or
 * a file on GitHub that `inRepository` says isn't in the repository.
 */
export function brokenLinks(
  pages: Map<string, string>,
  files: Set<string>,
  inRepository: (path: string) => boolean,
): string[] {
  const broken: string[] = [];

  for (const [file, html] of pages) {
    for (const [, written] of html.matchAll(/\s(?:href|src|srcset)="([^"]*)"/g)) {
      const link = written.replaceAll("&amp;", "&");
      const onGitHub = link.match(/^https:\/\/github\.com\/fatlard1993\/lldtdd\/blob\/main\/([^#]*)/);
      if (onGitHub) {
        if (!inRepository(onGitHub[1])) broken.push(`${file}: ${link}`);
        continue;
      }
      // The scheme-less rest are the site's own; 404.html's base is the site itself
      if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith("/")) continue;

      const [path, anchor] = link.split("#");
      const target = path === "" ? file : path === "./" ? "index.html" : files.has(path) ? path : fileOf(path);
      const there = files.has(target) || pages.has(target);
      const anchored = !anchor || pages.get(target)?.includes(` id="${decodeURIComponent(anchor)}"`);
      if (!there || !anchored) broken.push(`${file}: ${link}`);
    }
  }

  return broken;
}
