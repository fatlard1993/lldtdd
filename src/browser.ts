// Running a claim in a real browser, for the claims that need one.
//
// A handful of design decisions are about *layout*: a textarea growing to fit its content, a popover
// flipping when it would overflow, two events rendering side by side. happy-dom computes no layout,
// so it reports 0 for every measurement -- which is not "this element is zero pixels tall" but
// "nobody laid this out". Those claims cannot be answered there at any effort, and reporting them as
// unmet gaps was misleading: the tool was not failing to check them, it was structurally unable to.
//
// Chrome is driven over the DevTools Protocol directly rather than through Playwright or Puppeteer.
// The reason is that this project has no build step and one runtime dependency-free story, and CDP
// over a WebSocket is about a hundred lines -- where the automation libraries bring a browser
// download, a version matrix, and a postinstall step. The trade is real: no selector engine, no
// auto-waiting, no cross-browser story. None of that is needed to measure a rendered box.
//
// If no browser is found, claims that asked for one stay **pending** (NO FALSE PASS, see
// src/ast/index.ts), which is why this file never throws for a missing browser.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Executables to try, in order. A system Chrome is preferred over a downloaded one because it is
 *  the browser the developer already trusts, and because nothing here needs a pinned version. */
const CANDIDATES = [
  "google-chrome", "chromium", "chromium-browser", "google-chrome-stable",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];

let cachedPath: string | null | undefined;

/** The browser this machine can offer, or null. Resolved once: the answer cannot change mid-run, and
 *  a claim-by-claim `which` would be the slowest part of a suite that finds nothing. */
export async function findBrowser(): Promise<string | null> {
  if (cachedPath !== undefined) return cachedPath;
  for (const candidate of CANDIDATES) {
    if (candidate.startsWith("/")) {
      if (existsSync(candidate)) return (cachedPath = candidate);
      continue;
    }
    // try/catch because Bun.spawnSync throws when `which` itself is absent from PATH, and this
    // file's contract is that a machine without a browser yields null, never a throw.
    try {
      const which = Bun.spawnSync(["which", candidate], { stdout: "pipe", stderr: "pipe" });
      if (which.exitCode === 0) return (cachedPath = candidate);
    } catch { /* no `which` on this machine: treat as not found */ }
  }
  return (cachedPath = null);
}

/**
 * Runs `body` in a real page with the module under test bound to `Subject`, and returns what it
 * returned.
 *
 *   const grew = await inBrowser("/abs/path/Input.js", `
 *     const i = new Subject({ tag: "textarea", appendTo: document.body });
 *     const before = i.elem.offsetHeight;
 *     i.elem.value = "a\\nb\\nc";
 *     i.elem.dispatchEvent(new Event("input", { bubbles: true }));
 *     await new Promise(r => setTimeout(r, 60));
 *     return i.elem.offsetHeight > before;
 *   `);
 *
 * The work happens in a spawned process rather than here. A generated DOM suite registers happy-dom
 * before importing anything, and happy-dom replaces both `fetch` and `WebSocket` -- the first blocks a
 * devtools request as cross-origin, the second raises an unhandled error event. Neither shows up when
 * this is exercised on its own, so the separation is not tidiness: it is the difference between the
 * browser path working everywhere and working only outside the tests that need it.
 *
 * Returns `undefined` when no browser is available, which a generated test reads as "never asked"
 * rather than as "answered no".
 */
export async function inBrowser(modulePath: string, body: string): Promise<unknown> {
  if (!(await findBrowser())) return undefined;

  worker ??= startWorker();
  const answer = await worker.ask(JSON.stringify({ modulePath, body }));
  if (!answer.ok) throw new Error(answer.error ?? "inBrowser: the browser worker failed");
  return answer.value;
}

interface Answer { ok: boolean; value?: unknown; error?: string }
interface Worker { ask(question: string): Promise<Answer> }

/** Shared by every claim in the process, since a browser takes longer to start than a claim to answer. It stops when
 *  this process does and its stdin closes; `bun test` ends without waiting for it. Unreferenced, it would leave Bun
 *  nothing to sleep on, and waiting for an answer would spin a core. */
let worker: Worker | null = null;

function startWorker(): Worker {
  const proc = Bun.spawn(["bun", fileURLToPath(new URL("./browserWorker.ts", import.meta.url))], {
    stdin: "pipe", stdout: "pipe", stderr: "pipe",
  });
  const errors = new Response(proc.stderr).text();
  const waiting: Array<{ resolve(answer: Answer): void; reject(error: Error): void }> = [];

  const started: Worker = {
    ask: question => new Promise((resolve, reject) => {
      waiting.push({ resolve, reject });
      proc.stdin.write(`${question}\n`);
      proc.stdin.flush();
    }),
  };

  void (async () => {
    const decoder = new TextDecoder();
    let text = "";
    for await (const chunk of proc.stdout) {
      text += decoder.decode(chunk, { stream: true });
      const lines = text.split("\n");
      text = lines.pop() ?? "";
      for (const line of lines) waiting.shift()?.resolve(JSON.parse(line) as Answer);
    }
    // Gone before this process: the next claim starts another
    if (worker === started) worker = null;
    const why = (await errors).trim();
    for (const { reject } of waiting) reject(new Error(`inBrowser: the browser worker stopped${why ? ` -- ${why}` : ""}`));
  })();

  return started;
}
