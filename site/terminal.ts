// What the CLI prints, as it prints it to a person: run in a terminal, colors and all, and turned into HTML. The
// examples page and the docs' pictures are both made of this, so neither can show output lldtdd didn't write.

import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

export interface Printed {
  command: string;
  output: string;
  exitCode: number;
}

/** Runs lldtdd in a terminal of its own. It prints color only to one, and a pipe isn't. */
export async function runInTerminal(args: string[], cwd: string): Promise<Printed> {
  const env: Record<string, string | undefined> = { ...process.env, TERM: "xterm-256color" };
  for (const name of Object.keys(env)) if (name === "NO_COLOR" || name.startsWith("LLDTDD_")) delete env[name];

  const decoder = new TextDecoder();
  let output = "";
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd,
    env,
    // Wide enough that the terminal never wraps a line: the page it's shown on does that, at its own width
    terminal: { cols: 1000, rows: 50, data: (_terminal, bytes) => { output += decoder.decode(bytes, { stream: true }); } },
  });

  const exitCode = await proc.exited;
  proc.terminal?.close();
  return { command: ["lldtdd", ...args].join(" "), output: output.replaceAll("\r\n", "\n"), exitCode };
}

export const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const STYLES: Record<string, string> = {
  1: "bold", 2: "dim", 31: "red", 32: "green", 33: "yellow", 36: "cyan", 90: "gray",
};

/** Terminal output as HTML, each run of styled text in a span classed by its styles. */
export function ansiToHtml(text: string): string {
  const on = new Set<string>();
  let html = "";

  // Splitting on a pattern with a group alternates text and what the group held
  text.split(/\x1b\[([\d;]*)m/).forEach((part, index) => {
    if (index % 2 === 1) {
      for (const code of part.split(";")) {
        if (code === "0" || code === "") on.clear();
        else if (STYLES[code]) on.add(STYLES[code]);
        else throw new Error(`ansiToHtml: no style for the color code ${code}`);
      }
    } else if (part.includes("\x1b")) {
      throw new Error(`ansiToHtml: an escape sequence that isn't a color: ${JSON.stringify(part.slice(0, 80))}`);
    } else if (part) {
      html += on.size ? `<span class="${[...on].join(" ")}">${escapeHtml(part)}</span>` : escapeHtml(part);
    }
  });

  return html;
}

/** One line in a block that wraps, `html` being `text` marked up. What wraps hangs under the line's own words, past its
 *  indent and its mark, so a long claim still reads as one. */
function hangingLine(text: string, html: string): string {
  const hang = text.match(/^\s*(?:[-✓⊙◐○✗△→●!] +)?/u)![0].length;
  return `<span class="line"${hang ? ` style="--hang:${hang}ch"` : ""}>${html}\n</span>`;
}

export function terminalHtml({ command, output }: Printed): string {
  const lines = output.trimEnd().split("\n").map(line => hangingLine(line.replace(/\x1b\[[\d;]*m/g, ""), ansiToHtml(line)));
  return `<pre class="terminal"><span class="line"><span class="dim">$</span> <span class="bold">${escapeHtml(command)}</span>\n</span>${lines.join("")}</pre>`;
}

/** A document's own text, its headings bright and its reasons quiet. */
export const documentHtml = (markdown: string) =>
  `<pre class="document">${markdown.trimEnd().split("\n").map(line => {
    if (/^#+ /.test(line)) return hangingLine(line, `<span class="bold">${escapeHtml(line)}</span>`);
    const reason = line.search(/ \/\/ /);
    if (reason < 0) return hangingLine(line, escapeHtml(line));
    return hangingLine(line, `${escapeHtml(line.slice(0, reason))}<span class="dim">${escapeHtml(line.slice(reason))}</span>`);
  }).join("")}</pre>`;
