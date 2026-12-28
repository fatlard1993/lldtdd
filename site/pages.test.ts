import { describe, it, expect } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runAndCheck } from "../src/run.ts";
import { examplesPage, readExample } from "./examples.ts";
import { DOCS_SITE, EXAMPLES, NOT_FOUND, brokenLinks, fileOf, pageHtml, pageOrder, renderPage, siteHref, slugOf } from "./pages.ts";
import { ansiToHtml, documentHtml, runInTerminal, terminalHtml } from "./terminal.ts";
import { readWalkthrough } from "./walkthrough.ts";

const ROOT = resolve(import.meta.dir, "..");
const SOURCES = ["README.md", "GRAMMAR.md", "examples", "docs/states.md", "docs/commands.md"];

describe("siteHref", () => {
  const cases: Array<[from: string, written: string, onSite: string]> = [
    ["README.md", "docs/states.md", "states"],
    ["README.md", "./GRAMMAR.md#perspectives", "grammar#perspectives"],
    ["docs/states.md", "../GRAMMAR.md", "grammar"],
    ["docs/states.md", "commands.md#drift", "commands#drift"],
    ["docs/states.md", "../README.md", "./"],
    ["README.md", "examples/", "examples"],
    ["docs/states.md", "../examples/eventBus.lld.md", "examples#eventbus"],
    ["README.md", "docs/run.png", "run.png"],
    ["docs/states.md", "run.png", "run.png"],
    ["README.md", "LICENSE", "https://github.com/fatlard1993/lldtdd/blob/main/LICENSE"],
    ["README.md", "https://bun.sh", "https://bun.sh"],
    ["GRAMMAR.md", "#perspectives", "#perspectives"],
  ];
  for (const [from, written, onSite] of cases) {
    it(`${written} in ${from} is ${onSite}`, () => expect(siteHref(from, written, SOURCES)).toBe(onSite));
  }
});

describe("renderPage", () => {
  it("writes a heading's anchor as GitHub does, numbering a repeat", () => {
    expect(slugOf('Form 3b: Callback handlers: spy and thrower')).toBe("form-3b-callback-handlers-spy-and-thrower");
    const { html } = renderPage("docs/x.md", "# X\n\n## `styled()` / it\n\n## Same\n\n## Same\n", SOURCES);
    expect(html).toContain('id="styled--it"');
    expect(html).toContain('id="same"');
    expect(html).toContain('id="same-1"');
  });

  it("leaves the README's button to the site off the site", () => {
    const button = `<p><a href="${DOCS_SITE}"><img src="docs/read-the-docs.svg"></a></p>`;
    const { html } = renderPage("README.md", `# lldtdd\n\nRuns.\n\n${button}\n\nMore.\n`, SOURCES);
    expect(html).not.toContain("read-the-docs");
    expect(html).toContain("More.");
  });

  it("offers a phone the narrow picture where there is one", () => {
    const render = (pictures: string[]) => renderPage("README.md", "![A run](docs/run.png)", SOURCES, pictures).html;
    expect(render(["run.png", "run-narrow.png"])).toContain('srcset="run-narrow.png"');
    expect(render(["run.png"])).not.toContain("srcset");
  });
});

it("orders pages as the README's Learn more does, then the ones it leaves out", () => {
  const readme = "# x\n\n[C](docs/commands.md)\n\n## Learn more\n\n- [E](examples/)\n- [S](docs/states.md)\n\n## License\n";
  expect(pageOrder(readme, SOURCES)).toEqual(["README.md", "examples", "docs/states.md", "GRAMMAR.md", "docs/commands.md"]);
});

describe("brokenLinks", () => {
  const check = (link: string) =>
    brokenLinks(new Map([["index.html", `<a href="${link}">x</a>`], ["states.html", '<h2 id="why">Why</h2>']]),
      new Set(["run.png"]), path => path === "LICENSE");

  it("passes links to a page, its heading, a picture, a file on GitHub, and another site", () => {
    for (const link of ["states", "./", "states#why", "run.png", "https://github.com/fatlard1993/lldtdd/blob/main/LICENSE", "https://bun.sh"]) {
      expect(check(link)).toEqual([]);
    }
  });

  it("names links to a page, a heading, a picture or a repository file that isn't there", () => {
    for (const link of ["gone", "states#gone", "#gone", "gone.png", "https://github.com/fatlard1993/lldtdd/blob/main/GONE"]) {
      expect(check(link)).toEqual([`index.html: ${link}`]);
    }
  });
});

describe("terminal output", () => {
  it("keeps the CLI's colors, nested ones included, and escapes its text", () => {
    expect(ansiToHtml("\x1b[31m✗\x1b[0m a < b")).toBe('<span class="red">✗</span> a &lt; b');
    expect(ansiToHtml("\x1b[2ma\x1b[36mb\x1b[0mc")).toBe('<span class="dim">a</span><span class="dim cyan">b</span>c');
  });

  it("refuses an escape it has no picture of, rather than dropping it", () => {
    expect(() => ansiToHtml("\x1b[45mx")).toThrow("45");
    expect(() => ansiToHtml("\x1b[2Jx")).toThrow("isn't a color");
  });

  it("is a real run, in color, with its exit code", async () => {
    const run = await runInTerminal(["run", "--no-mutate", "lld/fixtures/failing.lld.md"], ROOT);
    expect(run.exitCode).toBe(1);
    expect(terminalHtml(run)).toContain('<span class="red">✗</span>');
  }, 30_000);

  it("shows a document's own text and nothing else", () => {
    const text = documentHtml("# T\n\n- a -> `B` // why\n  - f(1) -> 2\n").replace(/<[^>]*>/g, "").replaceAll("&gt;", ">");
    expect(text).toBe("# T\n\n- a -> `B` // why\n  - f(1) -> 2\n");
  });
});

// The same check the build makes, without running the examples, so a pull request that breaks a link fails here.
it("every link in the docs goes somewhere", async () => {
  const docs = await readdir(join(ROOT, "docs"));
  const read = (path: string) => Bun.file(join(ROOT, path)).text();
  const sources = pageOrder(await read("README.md"), [
    "README.md", "GRAMMAR.md", "STYLE.md", "SECURITY.md", EXAMPLES,
    ...docs.filter(name => name.endsWith(".md")).map(name => `docs/${name}`),
  ]);
  const documents = (await readdir(join(ROOT, "examples"))).filter(name => name.endsWith(".lld.md"));
  const examples = examplesPage(await Promise.all(documents.map(name =>
    readExample(ROOT, `examples/${name}`, async path => ({ command: path, output: "", exitCode: 0 })))));
  const pages = await Promise.all(sources.map(async source =>
    source === EXAMPLES ? examples : renderPage(source, await read(source), sources, docs)));

  const html = new Map([...pages, NOT_FOUND].map(page => [fileOf(page.route), pageHtml(DOCS_SITE, page, pages)]));
  expect(brokenLinks(html, new Set([...docs, "style.css", "favicon.svg"]), path => existsSync(join(ROOT, path)))).toEqual([]);
});

// docs/getting-started.md tells the reader to write these files and says what each run does.
describe("the walkthrough in docs/getting-started.md", () => {
  async function run(document: string, code?: string) {
    const dir = await mkdtemp(join(tmpdir(), "lldtdd-walkthrough-"));
    try {
      await Bun.write(join(dir, "shipping.lld.md"), document);
      if (code) await Bun.write(join(dir, "shipping.ts"), code);
      return await runAndCheck("shipping.lld.md", dir, { silent: true });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it("goes from all pending, to one surviving mutation, to none, to a failure", async () => {
    const { firstDraft, document, code, slipped } = await readWalkthrough();
    const [unwritten, written, finished, changed] = await Promise.all([
      run(firstDraft), run(firstDraft, code), run(document, code), run(document, slipped),
    ]);

    expect(unwritten).toMatchObject({ passed: 0, failed: 0, exitCode: 0 });
    expect(unwritten.pending).toBeGreaterThan(0);
    expect(written).toMatchObject({ failed: 0, pending: 0, survivingMutations: 1, exitCode: 0 });
    expect(finished).toMatchObject({ failed: 0, pending: 0, survivingMutations: 0, exitCode: 0 });
    expect(changed.exitCode).toBe(1);
  }, 60_000);
});
