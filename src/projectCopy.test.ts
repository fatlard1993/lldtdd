import { describe, it, expect, beforeAll, afterEach } from "bun:test";
import { mkdtemp, mkdir, readdir, readFile, realpath, rm, stat, symlink, truncate, unlink, writeFile } from "fs/promises";
import { existsSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, relative } from "path";
import { runAndCheck } from "./run.ts";
import { copyProject, ProjectCopies, projectRoot, type ProjectCopy } from "./projectCopy.ts";
import { warmTsMorph, WARMUP_TIMEOUT_MS } from "./testWarmup.ts";

beforeAll(warmTsMorph, WARMUP_TIMEOUT_MS);

const CLI = new URL("./cli.ts", import.meta.url).pathname;

async function project(files: Record<string, string>): Promise<string> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "lldtdd-project-")));
  for (const [path, text] of Object.entries({ "package.json": '{"type":"module"}', ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

/** Every file under a folder with what it holds and when it last changed. */
async function snapshot(root: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const name of await readdir(root, { recursive: true })) {
    const s = await stat(join(root, name));
    found[name] = s.isFile() ? `${s.mtimeMs} ${await readFile(join(root, name), "utf-8")}` : "folder";
  }
  return found;
}

const run = (root: string, command: string, env: Record<string, string> = {}) => {
  const proc = Bun.spawnSync(["bun", CLI, command, "save.lld.md"], { cwd: root, env: { ...process.env, ...env } });
  return proc.stdout.toString() + proc.stderr.toString();
};

// `save` touches nothing unless its guard is removed, so whatever changes was a mutant's doing.
const saving = (writes: string) => ({
  "save.js": [
    `import { writeFileSync, rmSync } from "fs";`,
    `import { join } from "path";`,
    `export function save(text) {`,
    `  if (!text) return "nothing to save";`,
    writes,
    `  return "saved";`,
    `}`,
  ].join("\n"),
  "save.lld.md": '# Save\n> save.js\n\n## Saving\n**method:** `save`\n\n- save("") -> "nothing to save"\n',
  "data/record": "a real record",
  "data/old": "another",
});

describe("a mutation run leaves the project as it found it", () => {
  const wreck = (folder: string) => [
    `  writeFileSync(join(${folder}, "data/record"), "overwritten");`,
    `  writeFileSync(join(${folder}, "data/stray"), "");`,
    `  rmSync(join(${folder}, "data/old"));`,
  ].join("\n");

  const folders = {
    "its working folder": `"."`,
    "its own location": `import.meta.dir`,
    "PWD": `process.env.PWD`,
    "a variable naming a folder in the project": `process.env.SAVE_ROOT`,
  };
  for (const command of ["run", "mutate"]) {
    for (const [name, folder] of Object.entries(folders)) {
      it(`${command}: a mutant writing by ${name}`, async () => {
        const root = await project(saving(wreck(folder)));
        const before = await snapshot(root);
        const out = run(root, command, { PWD: root, SAVE_ROOT: root });
        expect(out).toContain("1 survived");
        expect(await snapshot(root)).toEqual(before);
      }, 60_000);
    }
  }

  it("a mutant writing into node_modules", async () => {
    const root = await project({ ...saving(`  writeFileSync("node_modules/dep/index.js", "");`), "node_modules/dep/index.js": "real" });
    const before = await snapshot(root);
    run(root, "run");
    expect(await snapshot(root)).toEqual(before);
  }, 60_000);

  it("and no copy of it behind, in a process that goes on afterwards", async () => {
    const root = await project(saving(""));
    const temp = await mkdtemp(join(tmpdir(), "lldtdd-left-"));
    const script = join(root, "go.ts");
    await writeFile(script, `import { runAndCheck } from ${JSON.stringify(new URL("./run.ts", import.meta.url).pathname)};\n` +
      `import { readdirSync } from "fs";\n` +
      `const r = await runAndCheck("save.lld.md", process.cwd(), { silent: true });\n` +
      `console.log(r.survivingMutations, readdirSync(process.env.TMPDIR).length);\n`);
    const proc = Bun.spawnSync(["bun", script], { cwd: root, env: { ...process.env, TMPDIR: temp } });
    expect(proc.stdout.toString()).toBe("1 0\n");
  }, 60_000);

  it("a mutant of a module reached through another one the document names", async () => {
    // The second module is imported by its own path. Left at the project's, it would write there.
    const root = await project({
      ...saving(""),
      "other.js": `import { writeFileSync } from "fs";\nimport { join } from "path";\n` +
        `export function where() { writeFileSync(join(import.meta.dir, "seen"), ""); return 1; }\n`,
      "save.lld.md": '# Save\n> save.js\n\n## Saving\n**method:** `save`\n\n- save("") -> "nothing to save"\n\n' +
        "## Other\n**module:** `other.js`\n**method:** `where`\n\n- where() -> 1\n",
    });
    // The document's own run writes `seen`; every mutant after it must not.
    const first = Bun.spawnSync(["bun", CLI, "run", "--no-mutate", "save.lld.md"], { cwd: root });
    expect(first.exitCode).toBe(0);
    await unlink(join(root, "seen"));
    const { runMutations, suiteRunner } = await import("./mutate.ts");
    const { translate } = await import("./translator/index.ts");
    const { parseFile } = await import("./parser.ts");
    const suite = await translate(await parseFile(join(root, "save.lld.md"), root));
    const { results, blocked } = await runMutations(join(root, "save.js"), suiteRunner(suite));
    expect(blocked).toBeUndefined();
    expect(results.length).toBeGreaterThan(0);
    expect(existsSync(join(root, "seen"))).toBe(false);
  }, 60_000);
});

describe("claims that only hold in the project itself", () => {
  it("are reported as not measured, never as mutants caught", async () => {
    const root = await project({
      ...saving(""),
      "save.js": `import { existsSync } from "fs";\nexport function save() {\n  return existsSync(".git") ? "yes" : "no";\n}\n`,
      "save.lld.md": '# Save\n> save.js\n\n## Saving\n**method:** `save`\n\n- save() -> "yes"\n',
    });
    await mkdir(join(root, ".git"));
    const outcome = await runAndCheckIn(root);
    expect(outcome).toMatchObject({ passed: 1, failed: 0, unmutated: 1, survivingMutations: 0, exitCode: 0 });
    expect(run(root, "run")).toContain("not run: 1 claim(s) that hold in the project fail in the copy");
    expect(run(root, "mutate")).toContain("No mutant was run");
  }, 60_000);

  async function runAndCheckIn(root: string) {
    const here = process.cwd();
    process.chdir(root);
    try { return await runAndCheck("save.lld.md", root, { silent: true }); } finally { process.chdir(here); }
  }
});

describe("copyProject", () => {
  let copy: ProjectCopy | undefined;
  afterEach(async () => { await copy?.remove(); copy = undefined; });

  it("undoes what a mutant did before the next one runs", async () => {
    const root = await project({ "m.js": "1", "data/a": "a", "data/b": "b", "data/deep/c": "c" });
    copy = await copyProject(join(root, "m.js"), root);
    const before = Object.keys(await snapshot(copy.cwd)).sort();
    await Bun.sleep(20);
    await writeFile(join(copy.cwd, "data/a"), "x"); // the same size, which a comparison by size would pass over
    await rm(join(copy.cwd, "data/deep"), { recursive: true });
    await unlink(join(copy.cwd, "data/b"));
    await mkdir(join(copy.cwd, "data/b"));
    await writeFile(join(copy.cwd, "stray"), "");

    await copy.restore();
    expect(Object.keys(await snapshot(copy.cwd)).sort()).toEqual(before);
    for (const name of ["a", "b"]) expect(await readFile(join(copy.cwd, "data", name), "utf-8")).toBe(name);
  });

  it("holds no way back into the project by a link", async () => {
    const outside = await project({ "folder/real": "real", "notes": "notes" });
    const root = await project({ "m.js": "1", "real.js": "2", "packages/b/index.js": "3", "node_modules/plain/index.js": "4" });
    await symlink("real.js", join(root, "inside"));
    await symlink(join(root, "real.js"), join(root, "absolute"));
    await symlink(join(root, "packages/b"), join(root, "node_modules/b"));
    await symlink(join(outside, "folder"), join(root, "out"));
    await symlink(join(outside, "notes"), join(root, "notes"));
    copy = await copyProject(join(root, "m.js"), root);

    for (const name of ["inside", "absolute", "node_modules/b", "node_modules/plain"]) {
      expect(relative(copy.cwd, await realpath(join(copy.cwd, name)))).not.toStartWith("..");
    }
    await writeFile(join(copy.cwd, "notes"), "overwritten");
    expect(await readFile(join(outside, "notes"), "utf-8")).toBe("notes");
    expect(copy.leftOut).toEqual(["out"]);
  });

  describe("copies running at once", () => {
    const both = async (root: string) => {
      const copies = new ProjectCopies();
      const where = (name: string) => Promise.all([0, 1].map(() => copies.use(join(root, "m.js"), async c => {
        await Bun.sleep(200); // held long enough that the other needs one of its own
        return realpath(join(c.cwd, name));
      })));
      return { copies, where };
    };

    it("share one copy of the dependencies", async () => {
      const root = await project({ "m.js": "1", "node_modules/dep/index.js": "" });
      const { copies, where } = await both(root);
      const [a, b] = await where("node_modules/dep");
      expect(a).toBe(b);
      expect(a).not.toStartWith(root);
      const [c, d] = await where("m.js");
      expect(c).not.toBe(d);
      await copies.remove();
      expect(existsSync(a)).toBe(false);
    });

    it("each have their own where the dependencies include the project's packages", async () => {
      const root = await project({ "m.js": "1", "packages/b/index.js": "", "node_modules/dep/index.js": "" });
      await mkdir(join(root, "node_modules/@me"));
      await symlink("../../packages/b", join(root, "node_modules/@me/b"));
      const { copies, where } = await both(root);
      const [a, b] = await where("node_modules/@me/b");
      expect(a).toEndWith("/packages/b");
      expect(a).not.toStartWith(root);
      expect(a).not.toBe(b);
      await copies.remove();
    });
  });

  it("leaves out the largest files when the whole is too much, and names them", async () => {
    const root = await project({ "m.js": "1", "video": "" });
    await truncate(join(root, "video"), 300 * 1024 * 1024);
    copy = await copyProject(join(root, "m.js"), root);
    expect(copy.leftOut).toEqual(["video"]);
    expect((await readdir(copy.cwd)).sort()).toEqual(["m.js", "package.json"]);
  });

  it("leaves out .git", async () => {
    const root = await project({ "m.js": "1", ".git/config": "" });
    copy = await copyProject(join(root, "m.js"), root);
    expect(existsSync(join(copy.cwd, ".git"))).toBe(false);
  });

  it("resolves a package installed above the project", async () => {
    const above = await project({ "node_modules/dep/index.js": "module.exports = { a: 1 };", "app/package.json": "{}",
      "app/m.js": 'import { a } from "dep"; console.log(a);' });
    copy = await copyProject(join(above, "app/m.js"), join(above, "app"));
    const proc = Bun.spawnSync(["bun", "m.js"], { cwd: copy.cwd });
    expect(proc.stdout.toString()).toBe("1\n");
  });

  it("starts in the same folder of the project, or at its root from outside it", async () => {
    const root = await project({ ".git/config": "", "packages/a/package.json": "{}", "packages/a/m.js": "1" });
    const module = join(root, "packages/a/m.js");
    expect(projectRoot(module, root)).toBe(root);
    copy = await copyProject(module, join(root, "packages/a"));
    expect(copy.cwd).toEndWith("/packages/a");
    await copy.remove();
    copy = await copyProject(module, tmpdir());
    expect(copy.cwd).toBe(copy.within(root));
  });

  it("refuses a project whose folder holds the home folder", () => {
    expect(() => projectRoot("/m.js", "/")).toThrow("holds your home folder");
  });
});
