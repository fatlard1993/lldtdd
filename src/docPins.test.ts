import { describe, it, expect } from "bun:test";
import { readFile } from "fs/promises";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// The README shows examples/auth.lld.md and tells the reader "run it yourself to see it pass".
// A tool whose entire thesis is that documents must not drift from what runs cannot let its own
// front-page example drift from the file it names -- that is the exact failure it exists to prevent,
// in the one place the tool otherwise cannot reach. This test reaches it: the fenced ```markdown
// block that opens with the auth document's title must be that document, byte for byte.
describe("README auth example", () => {
  it("matches examples/auth.lld.md verbatim", async () => {
    const readme = await readFile(resolve(REPO_ROOT, "README.md"), "utf-8");
    const shipped = (await readFile(resolve(REPO_ROOT, "examples/auth.lld.md"), "utf-8")).trimEnd();

    const blocks = readme.split(/```markdown\n/).slice(1).map(b => b.split("\n```")[0]);
    const authBlock = blocks.find(b => b.startsWith("# Auth Service"));

    expect(authBlock, "no ```markdown block starting with '# Auth Service' found in README").toBeDefined();
    expect(authBlock!.trimEnd()).toBe(shipped);
  });
});

// The commands block has drifted once already, when it was in the README: it omitted --fail-on-pending and
// --fail-on-weak while the CLI shipped both. Byte-for-byte pinning is wrong here, because the
// docs legitimately reformat the block for prose, so this pins the inventory instead: the set
// of commands and the set of flags must match between cli.ts's HELP text and the code block that
// opens docs/commands.md. Adding or removing either on one side fails, and the message names which
// side is missing what.
describe("docs/commands.md commands block", () => {
  const FLAG = /(?<![\w-])(--?[a-z][\w-]*)/g;
  const flagsIn = (text: string) => new Set([...text.matchAll(FLAG)].map(m => m[1]));

  async function inventories() {
    const { HELP } = await import("./cli.ts");
    const page = await readFile(resolve(REPO_ROOT, "docs/commands.md"), "utf-8");

    const block = page.split("```bash\n")[1]?.split("\n```")[0];
    expect(block, "docs/commands.md has no ```bash block").toBeDefined();

    const docsCommands = new Set(
      [...block!.matchAll(/^lldtdd (\w[\w-]*)/gm)].map(m => m[1]),
    );
    const helpCommands = new Set(
      [...HELP.split("Commands:")[1]!.split("Flags:")[0]!.matchAll(/^  (\w[\w-]*)/gm)].map(m => m[1]),
    );
    return { docsCommands, helpCommands, docsFlags: flagsIn(block!), helpFlags: flagsIn(HELP) };
  }

  it("lists every command the CLI's help text lists, and nothing more", async () => {
    const { docsCommands, helpCommands } = await inventories();
    const missingFromDocs = [...helpCommands].filter(c => !docsCommands.has(c));
    const missingFromHelp = [...docsCommands].filter(c => !helpCommands.has(c));
    expect(missingFromDocs,
      `cli.ts HELP lists commands docs/commands.md omits: ${missingFromDocs.join(", ")}`,
    ).toEqual([]);
    expect(missingFromHelp,
      `docs/commands.md lists commands cli.ts HELP does not: ${missingFromHelp.join(", ")}`,
    ).toEqual([]);
  });

  it("lists every flag the CLI's help text names, and nothing more", async () => {
    const { docsFlags, helpFlags } = await inventories();
    const missingFromDocs = [...helpFlags].filter(f => !docsFlags.has(f));
    const missingFromHelp = [...docsFlags].filter(f => !helpFlags.has(f));
    expect(missingFromDocs,
      `cli.ts HELP names flags docs/commands.md omits: ${missingFromDocs.join(", ")}`,
    ).toEqual([]);
    expect(missingFromHelp,
      `docs/commands.md names flags cli.ts HELP does not: ${missingFromHelp.join(", ")}`,
    ).toEqual([]);
  });
});
