// The examples page: each document in examples/, the code it describes, and what running it printed.

import { basename, join } from "node:path";
import { EXAMPLES, REPOSITORY, type Page } from "./pages.ts";
import { documentHtml, escapeHtml, terminalHtml, type Printed } from "./terminal.ts";

export interface Example {
  /** From the repository's root: examples/cart.lld.md. */
  path: string;
  document: string;
  codePath: string;
  code: string;
  printed: Printed;
}

/** An example's anchor: examples/eventBus.lld.md is #eventbus. */
const idOf = (path: string) => basename(path, ".lld.md").toLowerCase();

export async function readExample(root: string, path: string, run: (path: string) => Promise<Printed>): Promise<Example> {
  const document = await Bun.file(join(root, path)).text();
  const codePath = document.match(/^> (\S+)$/m)?.[1];
  if (!codePath) throw new Error(`${path} names no module`);
  const code = await Bun.file(join(root, codePath)).text();
  return { path, document, codePath, code, printed: await run(path) };
}

export function examplesPage(examples: Example[]): Page {
  const sections = examples.map(({ path, document }) => ({
    id: idOf(path),
    title: document.match(/^# (.+)$/m)?.[1] ?? idOf(path),
  }));
  const source = (path: string) => `<a href="${REPOSITORY}/blob/main/${path}"><code>${path}</code></a>`;
  const description =
    "Each document in the repository's examples folder, with what running it printed and the code it describes.";

  return {
    route: EXAMPLES,
    title: "Examples",
    description,
    sections,
    html: `<h1 id="examples">Examples</h1>
<p>${description} The runs were made when this page was built.</p>
<p>What the marks mean is in <a href="states">The five states</a>. For a first document of your own, copy the <a href="#auth">Auth Service</a>.</p>
${examples.map(({ path, document, codePath, code, printed }, index) => `<h2 id="${sections[index].id}">${escapeHtml(sections[index].title)}</h2>
<p>The document, ${source(path)}:</p>
${documentHtml(document)}
<p>What running it prints:</p>
${terminalHtml(printed)}
<details>
<summary>The code it describes, <code>${codePath}</code></summary>
<pre><code>${escapeHtml(code)}</code></pre>
</details>
`).join("")}`,
  };
}
