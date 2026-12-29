// Outcomes that ask a component something, in place of reading its insides:
//
//   -> n is gone                      -> kept stays && going leaves after 30ms
//   -> p opens after 200ms            -> calls[0] === n && n is gone
//   -> n is just below button         -> p is on screen          (where something is needs a browser group)
//
// None of these is JavaScript, so a part that is one can't be mistaken for an expression, or the reverse.

import type { ScenarioStep } from "../types.ts";

const NAME = /[a-zA-Z_$][\w$]*(?:\[\d+\]|\.[\w$]+)*/.source;
const TIME = /(\d+(?:\.\d+)?)\s*(ms|s)/.source;

type State = "there" | "gone" | "open" | "closed" | "announced assertively" | "announced politely";

const NOW = new RegExp(`^(${NAME}) is (there|gone|open|closed)$`);
const ANNOUNCES = new RegExp(`^(${NAME}) announces (assertively|politely)$`);
const STAYS = new RegExp(`^(${NAME}) stays(?: (open|closed))?$`);
const BECOMES = new RegExp(`^(${NAME}) (leaves|opens|closes)(?: after ${TIME})?$`);
const ON_SCREEN = new RegExp(`^(${NAME}) is on screen$`);
const PLACED = new RegExp(`^(${NAME}) is (?:(just )?(above|below|left of|right of)|(clear of)) (${NAME})$`);
const WAIT = new RegExp(`^wait ${TIME}$`);

const BECOMING: Record<string, State> = { leaves: "gone", opens: "open", closes: "closed" };

/** A word of this vocabulary after a name: close to an observation, whether or not it is one. */
const NEARLY = new RegExp(`${NAME}\\s+(?:is|stays|leaves|opens|closes|announces)\\b`);

const toMs = (amount: string, unit: string): number => Number(amount) * (unit === "s" ? 1000 : 1);

interface Check { code: string; timed?: boolean; placed?: boolean }

/** One observation, as the source text of an `ObservedCheck`, or null. */
function check(part: string): Check | null {
  const emit = (name: string, state: State, when?: string | number) => ({
    code: `{ of: ${name}, name: ${JSON.stringify(name)}, state: ${JSON.stringify(state)}${when === undefined ? "" : `, when: ${JSON.stringify(when)}`} }`,
    timed: when !== undefined,
  });

  const place = (name: string, placed: string): Check => ({ code: `{ of: ${name}, name: ${JSON.stringify(name)}, placed: { ${placed} } }`, placed: true });

  const onScreen = part.match(ON_SCREEN);
  if (onScreen) return place(onScreen[1], `where: "on screen"`);
  const placed = part.match(PLACED);
  if (placed) {
    const [, name, just, side, clear, to] = placed;
    return place(name, `where: ${JSON.stringify(side ?? clear)}, ${side ? `just: ${Boolean(just)}, ` : ""}to: ${to}, toName: ${JSON.stringify(to)}`);
  }
  const now = part.match(NOW);
  if (now) return emit(now[1], now[2] as State);
  const announces = part.match(ANNOUNCES);
  if (announces) return emit(announces[1], `announced ${announces[2]}` as State);
  const stays = part.match(STAYS);
  if (stays) return emit(stays[1], (stays[2] ?? "there") as State, "always");
  const becomes = part.match(BECOMES);
  if (becomes) return emit(becomes[1], BECOMING[becomes[2]], becomes[3] ? toMs(becomes[3], becomes[4]) : "eventually");
  return null;
}

/** Splits at each `&&` outside brackets and quotes, or not at all beside an operator that binds looser: in
 *  `a && b || c` neither side of the `&&` is a part that has to be true. */
export function conjuncts(outcome: string): string[] {
  const parts: string[] = [];
  let depth = 0, quote = "", start = 0;
  for (let i = 0; i < outcome.length; i++) {
    const c = outcome[i];
    if (quote) { if (c === quote && outcome[i - 1] !== "\\") quote = ""; continue; }
    if (`"'\``.includes(c)) quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (depth === 0 && /^(?:\|\||\?(?!\.)|=>)/.test(outcome.slice(i))) return [outcome.trim()];
    else if (depth === 0 && outcome.startsWith("&&", i)) { parts.push(outcome.slice(start, i)); start = i + 2; i++; }
  }
  return [...parts, outcome.slice(start)].map(part => part.trim());
}

/** Asserts an outcome a part at a time, so a failure names the part that isn't true. Like the `&&` it stands
 *  for, it goes no further than the first false one, and only the last has to be `true` itself. */
export function expectEach(outcome: string, bind = (code: string) => code): string {
  const parts = conjuncts(outcome);
  if (parts.length === 1) return `expect(${bind(outcome)}).toBe(true);`;
  return parts.map((part, i) =>
    `expect(${i < parts.length - 1 ? `Boolean(${bind(part)})` : bind(part)}, ${notTrue(part)}).toBe(true);`
  ).join("\n");
}

/** The same in a page, whose answer is `true` or the part that isn't. */
export function answerEach(outcome: string): string {
  return [...conjuncts(outcome).map(part => `if (!(${part})) return ${notTrue(part)};`), "return true;"].join("\n");
}

const notTrue = (part: string): string => JSON.stringify(`not true: ${part}`);

const withoutStrings = (code: string): string => code.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "''");

/**
 * The test body for a scenario that observes or waits: null when it does neither, and "unreadable" when it
 * nearly does, which has to stay pending rather than reach the generated file as broken code.
 *
 * `page` is the module to load in a real browser, for a group that asked for one.
 */
export function observedScenario(
  steps: ScenarioStep[], outcome: string, bind: (code: string) => string, page?: string,
): string | "unreadable" | null {
  const parts = conjuncts(outcome).map(part => ({ part, check: check(part) }));
  const waits = steps.some(step => WAIT.test(step.expression));
  const observes = parts.some(part => part.check);

  if (parts.some(({ part, check }) => !check && NEARLY.test(withoutStrings(part)))) return "unreadable";
  if (!waits && !observes) return null;

  if (page) return parts.some(part => part.check?.timed) ? "unreadable" : inPage(steps, parts, page);
  // Without layout every box is empty at the corner, and one empty box is below another
  if (parts.some(part => part.check?.placed)) return "unreadable";

  const clocked = waits || parts.some(part => part.check?.timed);
  // Under a held clock a real wait never ends
  if (clocked && steps.some(step => /^await\s+new\s+Promise\b.*\bsetTimeout\b/.test(step.expression))) return "unreadable";

  const lines = steps.map(({ expression, captures }) => {
    const wait = expression.match(WAIT);
    if (wait) return `await _clock.wait(${toMs(wait[1], wait[2])});`;
    return captures ? `const ${captures} = ${bind(expression)};` : `${bind(expression)};`;
  });
  const expressions = parts.filter(part => !part.check).map(({ part }) => `expect(${bind(part)}, ${notTrue(part)}).toBe(true);`);
  const checks = parts.flatMap(part => part.check?.code ?? []);

  const body = [
    ...lines,
    ...expressions,
    ...(checks.length ? [`expect(await unmet([${checks.join(", ")}]${clocked ? ", _clock" : ""})).toEqual([]);`] : []),
  ];
  return (clocked ? [`await withClock(async _clock => {`, ...body, `});`] : body).join("\n");
}

/** The same, run in a page, where a wait is a real one. */
function inPage(steps: ScenarioStep[], parts: Array<{ part: string; check: Check | null }>, page: string): string {
  const body = [
    ...steps.map(({ expression, captures }) => {
      const wait = expression.match(WAIT);
      if (wait) return `await new Promise(resolve => setTimeout(resolve, ${toMs(wait[1], wait[2])}));`;
      return captures ? `const ${captures} = ${expression};` : `${expression};`;
    }),
    `const _unmet = [];`,
    ...parts.filter(part => !part.check).map(({ part }) => `if ((${part}) !== true) _unmet.push(${notTrue(part)});`),
    `return [..._unmet, ...await unmetInPage([${parts.flatMap(part => part.check?.code ?? []).join(", ")}])];`,
  ].join("\n");
  return `const _page = await inBrowser(${JSON.stringify(page)}, ${JSON.stringify(body)});\nexpect(_page).toEqual([]);`;
}
