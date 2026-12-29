import { GlobalRegistrator } from "@happy-dom/global-registrator";
if (!(globalThis as { document?: unknown }).document) GlobalRegistrator.register();

import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { parse } from "./parser.ts";
import { tryDeterministic } from "./translator/deterministic.ts";
import { unmet, withClock } from "./runtime.ts";
import { findBrowser, inBrowser } from "./browser.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A component nothing here was written against, with each timing and state an option. */
class Banner {
  elem = document.createElement("section");
  shown = false;
  constructor({ role = "status", live, opensAfter, leavesAfter }: { role?: string; live?: string; opensAfter?: number; leavesAfter?: number } = {}) {
    this.elem.setAttribute("role", role);
    if (live) this.elem.setAttribute("aria-live", live);
    document.body.append(this.elem);
    if (opensAfter !== undefined) setTimeout(() => this.open(), opensAfter);
    if (leavesAfter !== undefined) setTimeout(() => this.elem.remove(), leavesAfter);
  }
  get isOpen() { return this.shown; }
  open() { this.shown = true; }
  close() { this.shown = false; }
}

const translated = (check: string, browser = false) => {
  const doc = parse(`# B\n\n> ./b.ts\n\n## G\n\n- c\n  - ${check}\n`, "/tmp/b.lld.md");
  return tryDeterministic(doc.groups[0].assertions[0].perspectives![0], { browser, modulePath: "/tmp/b.ts" });
};

/** Runs a check as a generated file would. */
async function run(check: string): Promise<void> {
  const code = translated(check)?.assertion.code;
  if (!code) throw new Error(`pending: ${check}`);
  const body = new Bun.Transpiler({ loader: "ts" }).transformSync(`async function check() { ${code} }`);
  await new Function("_SubjectCtor", "unmet", "withClock", "expect", `${body}\nreturn check;`)(Banner, unmet, withClock, expect)();
}

describe("an outcome that asks a component something", () => {
  const holds = [
    "new Subject() captures b -> b is there",
    "new Subject() captures b then b.elem.remove() -> b is gone",
    "new Subject() captures b then b.open() -> b is open && b.elem.tagName === \"SECTION\"",
    "new Subject() captures b -> b is closed",
    "new Subject({ role: \"alert\" }) captures b -> b announces assertively",
    "new Subject() captures b -> b announces politely",
    "new Subject({ role: \"note\", live: \"polite\" }) captures b -> b announces politely",
    "new Subject() captures b -> b stays && b stays closed",
    "new Subject({ leavesAfter: 30 }) captures b -> b leaves after 30ms",
    "new Subject({ leavesAfter: 1 }) captures b -> b leaves after 1ms",
    "new Subject({ leavesAfter: 4000 }) captures b then new Subject() captures c -> b leaves after 4s && c stays",
    "new Subject({ leavesAfter: 90000 }) captures b -> b leaves",
    "new Subject({ opensAfter: 200 }) captures b -> b opens after 200ms",
    "new Subject({ opensAfter: 200 }) captures b then wait 150ms -> b opens after 50ms",
    "new Subject({ opensAfter: 200 }) captures b then wait 0.2s then b.isOpen captures opened -> opened === true",
    "new Array(2).fill(0).map(() => new Subject()) captures all -> all[1] is there",
  ];
  for (const check of holds) it(`holds: ${check}`, () => run(check));

  const fails: Array<[string, string]> = [
    ["new Subject() captures b -> b is gone", "b is not gone"],
    ["new Subject({ role: \"alert\", live: \"off\" }) captures b -> b announces assertively", "b is not announced assertively"],
    ["new Subject({ leavesAfter: 500000 }) captures b -> b stays", "b did not stay there"],
    ["new Subject({ leavesAfter: 29 }) captures b -> b leaves after 30ms", "b was gone before 30ms"],
    ["new Subject({ leavesAfter: 31 }) captures b -> b leaves after 30ms", "b was not gone at 30ms"],
    ["new Subject() captures b -> b leaves", "b was never gone"],
    ["new Subject() captures b then b.elem.remove() -> b leaves", "b was gone from the start"],
    ["new Subject() captures b -> b is there && b.isOpen === true", "Expected: true"],
  ];
  for (const [check, why] of fails) it(`fails: ${check}`, () => expect(run(check)).rejects.toThrow(why));

  it("fails when a native dialog contradicts the component's isOpen", async () => {
    const elem = document.createElement("dialog");
    await expect(unmet([{ of: { elem, isOpen: true }, name: "d", state: "open" }])).rejects.toThrow("the dialog element says false");
  });
});

describe("what it leaves alone", () => {
  it("an outcome that is all JavaScript is asserted as written, each part by name", () => {
    expect(translated("new Subject() captures b -> b.isOpen === false && b.text === \"it is gone\"")?.assertion.code)
      .toBe("const b = new _SubjectCtor();\n" +
        "expect(Boolean(b.isOpen === false), \"not true: b.isOpen === false\").toBe(true);\n" +
        "expect(b.text === \"it is gone\", \"not true: b.text === \\\"it is gone\\\"\").toBe(true);");
  });

  const pending: Array<[string, string]> = [
    ["a word it doesn't know", "new Subject() captures b -> b is gonne"],
    ["an observation inside a larger expression", "new Subject() captures b -> (b is gone || true)"],
    ["a real wait under a held clock, which would never end", "new Subject() captures b then await new Promise(r => setTimeout(r, 50)) -> b stays"],
  ];
  for (const [why, check] of pending) it(`pending: ${why}`, () => expect(translated(check)).toBeNull());

  it("pending: a timed outcome in a page, whose clock isn't held", () =>
    expect(translated("new Subject() captures b -> b leaves after 30ms", true)).toBeNull());

  it("pending: anything in a browser group on a machine without one, which happy-dom would answer wrongly", () => {
    const scenario = parse("# B\n\n> ./b.ts\n\n## G\n\n- new Subject() captures b -> b.elem.offsetHeight === 0\n", "/tmp/b.lld.md").groups[0].assertions[0];
    expect(tryDeterministic(scenario, { browserMissing: true, modulePath: "/tmp/b.ts" })).toBeNull();
    expect(tryDeterministic(scenario, { modulePath: "/tmp/b.ts" })).not.toBeNull();
  });

  it("pending: a place outside a browser group, where nothing is laid out", () => {
    expect(translated("new Subject() captures b -> b is on screen")).toBeNull();
    expect(translated("new Subject() captures b then new Subject() captures c -> c is just below b")).toBeNull();
  });
});

describe.skipIf(!(await findBrowser()))("an outcome that asks where something is, in a real page", () => {
  /** One page for them all: each launch costs a second or so. */
  const SCENE = `
    const at = (left, top, width, height) => {
      const elem = document.createElement("div");
      elem.style.cssText = "position:fixed;left:" + left + "px;top:" + top + "px;width:" + width + "px;height:" + height + "px";
      document.body.append(elem);
      return elem;
    };
    const b = at(200, 200, 100, 30), point = new DOMRect(300, 230), hidden = at(0, 0, 10, 10);
    hidden.style.display = "none";
    const under = { elem: at(210, 236, 100, 30) }, far = at(200, 400, 50, 20), aside = at(400, 236, 50, 20);
    const over = at(250, 210, 100, 30), beside = at(306, 200, 50, 30), off = at(-20, 0, 50, 50), sliding = at(200, 600, 50, 20);
    sliding.animate([{ top: "600px" }, { top: "236px" }], { duration: 300, fill: "forwards" });
  `;
  const EXPECTED: Array<[string, true | string]> = [
    ["under is just below b", true],
    ["b is just above under", true],
    ["beside is just right of b", true],
    ["b is just left of beside", true],
    ["far is below b", true],
    ["far is just below b", "far is not just below b: far 200,400 to 250,420; b 200,200 to 300,230"],
    ["aside is below b", true],
    ["aside is just below b", "aside is not just below b"],
    ["b is just above point", true],
    ["over is clear of b", "over is not clear of b"],
    ["under is clear of b", true],
    ["over is below b", "over is not below b"],
    ["b is on screen", true],
    ["off is on screen", "off is not on screen: -20,0 to 30,50"],
    ["sliding is just below b", true],
    ["b is there", true],
    ["b is gone", "b is not gone"],
    ["hidden is above b", "hidden isn't drawn"],
  ];

  let answers: string[][];
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "lldtdd-placed-"));
    const module = join(dir, "m.js");
    await Bun.write(module, "export default class {}");
    const asked = EXPECTED.map(([outcome]) => {
      const checks = (translated(`new Subject() captures s -> ${outcome}`, true)?.assertion.code ?? "").match(/unmetInPage\((.*)\)\];"\);/)![1];
      return `await unmetInPage(${JSON.parse(`"${checks}"`)}).catch(e => [e.message])`;
    });
    answers = await inBrowser(module, `${SCENE} return [${asked.join(", ")}];`) as string[][];
  }, 60_000);
  afterAll(() => rm(dir, { recursive: true, force: true }));

  EXPECTED.forEach(([outcome, expected], i) => it(`${expected === true ? "holds" : "fails"}: ${outcome}`, () => {
    if (expected === true) expect(answers[i]).toEqual([]);
    else expect(answers[i].join()).toContain(expected);
  }));
});
