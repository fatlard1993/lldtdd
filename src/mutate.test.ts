import { describe, it, expect, beforeAll } from "bun:test";
import { mkdtemp, writeFile, readdir } from "fs/promises";
import { tmpdir } from "os";
import { basename, join } from "path";
import { buildMutations, runMutations, suiteRunner, summarizeMutations } from "./mutate.ts";
import { translate } from "./translator/index.ts";
import { synthesize } from "./synthesis/index.ts";
import { parseFile } from "./parser.ts";
import type { RunResult } from "./types.ts";
import type { MutantRunner } from "./mutate.ts";
import { warmTsMorph, WARMUP_TIMEOUT_MS } from "./testWarmup.ts";

beforeAll(warmTsMorph, WARMUP_TIMEOUT_MS);

/**
 * These tests exist because of a specific bug, and the shape of the bug is worth stating: every
 * mutant of a module with a runtime relative import was reported as killed.
 *
 * Two causes compounded. Mutants were written to the OS temp directory, where `./helper.ts` does
 * not resolve, so the mutant never loaded; and a run that never loaded produced zero passing
 * tests, which the runner could not tell apart from a run where the claims caught the mutant. The
 * failure mode pointed the wrong way -- the tool reported the strongest possible result exactly
 * where it had learned nothing.
 *
 * Nothing in the existing suite could have caught it. The modules this project mutates import
 * only Node builtins and type-only siblings, both of which are erased before runtime, so the
 * dogfooding was structurally blind to the case that describes most real code.
 */

const runResult = (over: Partial<RunResult> = {}): RunResult => ({
  suiteName: "s", modulePath: "m", passed: 0, failed: 0, pending: 0, indirect: 0, shallow: 0, cases: [], duration: 1, ...over,
});

/** A runner that answers the same for every mutant, and passes the module as it is. */
const mutantsGive = (result: RunResult): MutantRunner => async path =>
  basename(path).startsWith(".lldtdd-mut-") ? result : runResult({ passed: 1 });

async function moduleWithRelativeImport(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lldtdd-mut-"));
  await writeFile(join(dir, "helper.ts"), "export const LIMIT = 3;\n");
  const mod = join(dir, "subject.ts");
  await writeFile(mod,
    'import { LIMIT } from "./helper.ts";\n\n' +
    "export function check(n: number): boolean {\n" +
    "  if (n === LIMIT) return true;\n" +
    "  return false;\n" +
    "}\n");
  return mod;
}

describe("runMutations -- outcome classification", () => {
  it("does not report a mutant that never loaded as killed", async () => {
    const mod = await moduleWithRelativeImport();
    const { results } = await runMutations(mod, mutantsGive(runResult({ failed: 3, crashed: true })));

    expect(results.length).toBeGreaterThan(0);
    expect(results.every(r => r.outcome === "errored")).toBe(true);
    // The precise regression: `crashed` presents as failed > 0, which reads as a kill unless the
    // flag is consulted first.
    expect(results.some(r => r.outcome === "killed")).toBe(false);
  });

  it("treats a run where no test executed as errored, not as a kill", async () => {
    const mod = await moduleWithRelativeImport();
    const { results } = await runMutations(mod, mutantsGive(runResult()));
    expect(results.length).toBeGreaterThan(0);
    expect(results.every(r => r.outcome === "errored")).toBe(true);
  });

  it("reports a mutant no claim noticed as survived", async () => {
    const mod = await moduleWithRelativeImport();
    const { results } = await runMutations(mod, mutantsGive(runResult({ passed: 2 })));
    expect(results.length).toBeGreaterThan(0);
    expect(results.every(r => r.outcome === "survived")).toBe(true);
  });

  it("reports a mutant some claim caught as killed", async () => {
    const mod = await moduleWithRelativeImport();
    const { results } = await runMutations(mod, mutantsGive(runResult({ passed: 1, failed: 1 })));
    expect(results.length).toBeGreaterThan(0);
    expect(results.every(r => r.outcome === "killed")).toBe(true);
  });

  it("writes each mutant beside what it imports, and not in the project", async () => {
    const mod = await moduleWithRelativeImport();
    const dir = join(mod, "..");
    const seen: string[][] = [];

    await runMutations(mod, async path => {
      seen.push((await readdir(join(path, ".."))).map(f => f.startsWith(".lldtdd-mut-") ? "mutant" : f).sort());
      expect(path.startsWith(dir)).toBe(false);
      expect((await readdir(dir)).sort()).toEqual(["helper.ts", "subject.ts"]);
      return runResult({ passed: 1 });
    });

    expect(seen).toContainEqual(["helper.ts", "mutant", "subject.ts"]);
  });

  it("tries the unchanged claims again before giving up on them", async () => {
    const mod = await moduleWithRelativeImport();
    const failingFirst = (times: number): MutantRunner => async path => {
      if (basename(path).startsWith(".lldtdd-mut-")) {
        await Bun.sleep(50); // so the others look whether to go on between the two tries
        return runResult({ passed: 1, failed: 1 });
      }
      if (times-- > 0) return runResult({ failed: 1 });
      await Bun.sleep(300);
      return runResult({ passed: 1 });
    };

    const flaky = await runMutations(mod, failingFirst(1));
    expect(flaky.blocked).toBeUndefined();
    // A mutant nobody ran is a hole, which only a spread turns into something to look at.
    expect([...flaky.results].every(r => r?.outcome === "killed")).toBe(true);
    expect((await runMutations(mod, failingFirst(2))).blocked).toContain("fail in the copy");
  });

  it("returns nothing for a module that does not exist", async () => {
    expect(await runMutations("/nonexistent/module.ts", async () => runResult())).toEqual({ results: [] });
  });

  /**
   * A copy of the project can be hundreds of megabytes, and Ctrl-C during the mutation pass is the
   * ordinary way a user ends a slow run.
   *
   * Run out-of-process because that is the only place a signal means anything. The runner never
   * resolves, which parks the pass with a copy on disk.
   * Its timer stands in for the suite a real runner waits on: with nothing pending, Bun 1.5 exits.
   */
  it("removes the copy when the process is interrupted mid-run", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lldtdd-sig-"));
    const mod = join(dir, "subject.ts");
    await writeFile(mod, "export const eq = (a: number, b: number) => a === b;\n");

    const driver = join(dir, "driver.ts");
    await writeFile(driver, [
      `import { runMutations } from ${JSON.stringify(new URL("./mutate.ts", import.meta.url).pathname)};`,
      `await runMutations(${JSON.stringify(mod)}, () => new Promise(() => { setInterval(() => {}, 1000); }));`,
    ].join("\n"));

    const temp = await mkdtemp(join(tmpdir(), "lldtdd-sig-temp-"));
    const orphans = async () => (await readdir(temp)).filter(f => f.startsWith("lldtdd-copy-"));
    const proc = Bun.spawn(["bun", "run", driver], {
      stdout: "ignore", stderr: "ignore", env: { ...process.env, TMPDIR: temp },
    });

    for (let i = 0; i < 200 && (await orphans()).length === 0; i++) await Bun.sleep(25);
    // Assert the window actually opened, so a setup that never made a copy cannot pass by
    // finding nothing to clean up.
    expect((await orphans()).length).toBeGreaterThan(0);

    proc.kill("SIGINT");
    await proc.exited;

    expect(await orphans()).toEqual([]);
  }, 20000);
});

describe("buildMutations -- every mutant must parse", () => {
  // A mutant that does not parse cannot load, and before the outcome split it was scored as a
  // kill. Two operators were generating invalid code; these pin the shapes that broke them.

  it("keeps the block intact when neutralising a guard that opens one", () => {
    // Deleting the `if` line took the `{` with it and orphaned the closing brace.
    const source = [
      "export function f(x: string | null) {",
      "  if (!x) {",
      "    return 0;",
      "  }",
      "  return x.length;",
      "}",
    ].join("\n");
    const guard = buildMutations(source).filter(m => /guard removed/.test(m.mutation.description));
    expect(guard.length).toBeGreaterThan(0);
    for (const m of guard) expect(m.mutated).toContain("}");
  });

  it("does not mutate a return statement that continues onto the next line", () => {
    // `return {` has no semicolon, so rewriting the line to `return null` orphaned the object
    // body underneath it.
    const source = [
      "export function f() {",
      "  return {",
      "    a: 1,",
      "  };",
      "}",
    ].join("\n");
    expect(buildMutations(source).filter(m => /return value/.test(m.mutation.description))).toEqual([]);
  });

  it("negates a throw guard whose condition contains nested parens", () => {
    // The old `[^)]+` match stopped at the inner paren and produced `if (!(isBad(x))`.
    const source = [
      "export function f(x: string) {",
      "  if (isBad(x)) {",
      "    throw new Error('bad');",
      "  }",
      "  return x;",
      "}",
      "function isBad(s: string) { return s === ''; }",
    ].join("\n");
    const negated = buildMutations(source).find(m => /throw guard negated/.test(m.mutation.description));
    expect(negated).toBeDefined();
    expect(negated!.mutated).toContain("if (!(isBad(x)))");
  });

  it("emits only mutants that parse, across every operator", () => {
    // The backstop. Operators are written not to emit broken code; this is what keeps a future
    // operator's edge case from silently becoming a false green again.
    const source = [
      "export function f(a: number | null, b: string) {",
      "  if (a === null) { return 'none'; }",
      "  if (!b) {",
      "    throw new Error('empty');",
      "  }",
      "  if (a === 0) return true;",
      "  const shape = {",
      "    a,",
      "    b,",
      "  };",
      "  return shape;",
      "}",
    ].join("\n");
    const mutations = buildMutations(source);
    expect(mutations.length).toBeGreaterThan(0);
    for (const m of mutations) {
      expect(() => new Bun.Transpiler({ loader: "ts" }).transformSync(m.mutated)).not.toThrow();
    }
  });

  it("produces no mutations for source with no mutable patterns", () => {
    expect(buildMutations("export const x = 1;\n")).toEqual([]);
  });
});

/**
 * Every outcome above is classified against a stubbed runner, and run.test.ts covers `survived`
 * and `errored` end to end. `killed` had neither: nothing anywhere asserted that a real mutant,
 * written to disk and executed by the real runner, is actually caught by real claims.
 *
 * That is the outcome the tool reports as good news, so it is the one worth proving. A bug that
 * scored every mutant `killed` is exactly the bug this file was opened for, and a stub cannot
 * distinguish "the claims caught it" from "the classifier said so".
 */
describe("runMutations -- a real mutant, killed by a real claim", () => {
  it("kills every mutant of a function the document fully describes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lldtdd-killed-"));
    const modulePath = join(dir, "subject.ts");
    await writeFile(modulePath, "export function double(n: number): number {\n  return n * 2;\n}\n");
    const docPath = join(dir, "s.lld.md");
    await writeFile(docPath,
      "# S\n> ./subject.ts\n\n## Doubling\n**method:** `double`\n\n" +
      "- double(2) -> 4\n- double(3) -> 6\n- double(0) -> 0\n");

    const suite = await synthesize(await translate(await parseFile(docPath, dir), { execute: true }));
    const { results } = await runMutations(modulePath, suiteRunner(suite));
    const summary = summarizeMutations(results);

    expect(summary.total).toBeGreaterThan(0);   // mutants were actually generated
    expect(summary.errored.length).toBe(0);     // every one of them loaded and ran
    expect(summary.survived.length).toBe(0);    // and the claims caught all of them
    expect(summary.killed).toBe(summary.total);
    expect(summary.clean).toBe(true);
  }, 120_000);
});
