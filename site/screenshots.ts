// The docs' pictures, each a run of lldtdd made here and now, into docs/. Each is taken twice: wide, and as a phone
// shows it, the document above its run.
//
//   bun site/screenshots.ts              every picture
//   bun site/screenshots.ts drift lint   only the ones named
//
// It drives the Chrome lldtdd itself uses for browser claims. Each picture names what its run has to have printed, so
// a run that went wrong stops here rather than being photographed.

import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { closeSharedSession, session } from "../src/browserWorker.ts";
import { trackTempDir } from "../src/tempFiles.ts";
import { narrowName } from "./pages.ts";
import { documentHtml, runInTerminal, terminalHtml } from "./terminal.ts";
import { readWalkthrough } from "./walkthrough.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

interface Shot {
  /** A folder the run is made in, when it isn't this repository. */
  folder?: () => Promise<string>;
  args: string[];
  printed: string[];
  exitCode?: number;
  /** Show the document beside its run. */
  beside?: string;
}

async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "lldtdd-shot-"));
  trackTempDir(folder);
  return folder;
}

/** Commits everything in `folder`, as no one in particular and with none of this machine's git settings. */
function commit(folder: string): void {
  for (const args of [["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", "as it was"]]) {
    const { success, stderr } = Bun.spawnSync(["git", "-c", "user.name=docs", "-c", "user.email=docs@example.com", ...args], {
      cwd: folder,
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    });
    if (!success) throw new Error(`git ${args[0]}: ${stderr}`);
  }
}

const walkthrough = await readWalkthrough();

async function shipping(document: string, code?: string, committedCode?: string): Promise<string> {
  const folder = await tempFolder();
  await Bun.write(join(folder, "shipping.lld.md"), document);
  if (committedCode) await Bun.write(join(folder, "shipping.ts"), committedCode);
  commit(folder);
  if (code) await Bun.write(join(folder, "shipping.ts"), code);
  return folder;
}

/** The cart example, committed, and then given a currency. */
async function changedCart(): Promise<string> {
  const folder = await tempFolder();
  await cp(join(ROOT, "examples"), join(folder, "examples"), { recursive: true });
  commit(folder);

  const path = join(folder, "examples", "cart.ts");
  const before = await Bun.file(path).text();
  const after = before.replace("itemId: string, qty = 1)", 'itemId: string, qty = 1, currency = "usd")');
  if (after === before) throw new Error("examples/cart.ts's addItem is not the one the drift picture changes");
  await Bun.write(path, after);
  return folder;
}

const SHIPPING_RUN = ["run", "shipping.lld.md"];
const SHOTS: Record<string, Shot> = {
  "run": {
    folder: () => shipping(walkthrough.document, walkthrough.code), args: SHIPPING_RUN, beside: "shipping.lld.md",
    printed: ["4 passed", "✓ mutations"],
  },
  "states": {
    args: ["run", "lld/fixtures/states.lld.md"], beside: "lld/fixtures/states.lld.md",
    printed: ["2 passed", "1 failed", "1 via perspectives", "1 no-throw only", "1 pending"], exitCode: 1,
  },
  "first-run": {
    folder: () => shipping(walkthrough.firstDraft), args: SHIPPING_RUN,
    printed: ["module not found: shipping.ts", "5 pending"],
  },
  "surviving-mutation": {
    folder: () => shipping(walkthrough.firstDraft, walkthrough.code), args: SHIPPING_RUN,
    printed: ["3 passed", "1 survived", "guard is never asserted"],
  },
  "regression": {
    folder: () => shipping(walkthrough.document, walkthrough.slipped, walkthrough.code), args: SHIPPING_RUN,
    printed: ["Expected: 0", "Received: 599"], exitCode: 1,
  },
  "drift": {
    folder: changedCart, args: ["drift", "examples/cart.lld.md"],
    printed: ["CHANGED  addItem", "Potentially affected claims"],
  },
  "lint": {
    args: ["lint", "lld/fixtures/states.lld.md"], printed: ["no-throw only", "only ever be pending", "2 warnings"],
  },
};

const wanted = process.argv.slice(2);
const unknown = wanted.filter(name => !SHOTS[name]);
if (unknown.length > 0) {
  console.error(`No picture called ${unknown.join(", ")}. There are: ${Object.keys(SHOTS).join(", ")}`);
  process.exit(2);
}

const style = await Bun.file(join(ROOT, "site", "style.css")).text();
const FRAME = `
  body { width: max-content; padding: 0; font-size: 16px; }
  figure { display: flex; align-items: stretch; margin: 0; background: var(--sunk); }
  pre { width: 760px; margin: 0; padding: 18px 20px; border: 0; border-radius: 0; font-size: 14px; }
  .document { width: 540px; }
  .document + .terminal { width: 640px; }
  .narrow { display: block; }
  .narrow pre { width: 380px !important; padding: 14px; font-size: 13px; }
`;

async function html(name: string, { folder, args, printed, exitCode = 0, beside }: Shot): Promise<string> {
  const cwd = folder ? await folder() : ROOT;
  const run = await runInTerminal(args, cwd);
  const plain = run.output.replace(/\x1b\[[\d;]*m/g, "");
  const missing = printed.filter(text => !plain.includes(text));
  if (missing.length > 0 || run.exitCode !== exitCode) {
    throw new Error(`${name}: exit ${run.exitCode}, without ${JSON.stringify(missing)} in what it printed:\n${plain}`);
  }

  const document = beside ? documentHtml(await Bun.file(join(cwd, beside)).text()) : "";
  return `<!doctype html><meta charset="utf-8"><style>${style}${FRAME}</style><figure>${document}${terminalHtml(run)}</figure>`;
}

const browser = await session();
if (!browser) throw new Error("The pictures are taken in Chrome or Chromium, and there is none on PATH");

// Every run at once, then the pictures one by one in the one browser
const names = wanted.length > 0 ? wanted : Object.keys(SHOTS);
const shown = await Promise.all(names.map(async name => ({ name, html: await html(name, SHOTS[name]) })));

for (const { name, html } of shown) {
  const page = await browser.open();
  const { frameTree } = await page.send("Page.getFrameTree") as { frameTree: { frame: { id: string } } };
  await page.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
  for (const file of [`${name}.png`, narrowName(`${name}.png`)]) {
    const { result } = await page.send("Runtime.evaluate", {
      expression: `(() => {
        const figure = document.querySelector("figure");
        figure.classList.toggle("narrow", ${file !== `${name}.png`});
        const { width, height } = figure.getBoundingClientRect();
        return { width, height };
      })()`,
      returnByValue: true,
    }) as { result: { value: { width: number; height: number } } };
    const { data } = await page.send("Page.captureScreenshot", {
      format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, ...result.value, scale: 2 },
    }) as { data: string };

    await Bun.write(join(ROOT, "docs", file), Buffer.from(data, "base64"));
  }
  await page.close();
  console.log(`docs/${name}.png`);
}

await closeSharedSession();
process.exit(0);
