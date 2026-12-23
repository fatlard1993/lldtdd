// What a check can ask of any component, defined once. Imported by the runtime and bundled into the page a
// browser claim runs in, so it can import nothing itself.

/** A component, or an element itself. */
type Observable = Element | ({ elem?: Element | null } & Record<string, unknown>);

const elementOf = (subject: Observable): Element | null =>
  subject instanceof Element ? subject : subject.elem ?? null;

const LIVE_BY_ROLE: Record<string, string> = { alert: "assertive", status: "polite", log: "polite" };

/** What can be asked of any component. None of these reads its private state. */
const OBSERVABLES = {
  present: (subject: Observable): boolean => Boolean(elementOf(subject)?.isConnected),

  /** Its own `isOpen`, held to what a native dialog says when it is one. */
  open(subject: Observable): boolean {
    const member = (subject as Record<string, unknown>).isOpen;
    const said = typeof member === "function" ? member.call(subject) : member;
    const elem = elementOf(subject);
    const native = elem?.tagName === "DIALOG" ? Boolean((elem as HTMLDialogElement).open) : undefined;
    if (typeof said !== "boolean") {
      if (native === undefined) throw new Error("it has no `isOpen` to ask, and isn't a dialog");
      return native;
    }
    if (native !== undefined && said !== native) throw new Error(`isOpen says ${said}, but the dialog element says ${native}`);
    return said;
  },

  /** How a screen reader hears it: an explicit `aria-live` outranks the role's own. */
  announced(subject: Observable): string {
    const elem = elementOf(subject);
    return elem?.getAttribute("aria-live") ?? LIVE_BY_ROLE[elem?.getAttribute("role") ?? ""] ?? "off";
  },
};

export const STATES: Record<string, (subject: Observable) => boolean> = {
  there: OBSERVABLES.present,
  gone: subject => !OBSERVABLES.present(subject),
  open: OBSERVABLES.open,
  closed: subject => !OBSERVABLES.open(subject),
  "announced assertively": subject => OBSERVABLES.announced(subject) === "assertive",
  "announced politely": subject => OBSERVABLES.announced(subject) === "polite",
};

/** Anything with a box: a component, an element, or a `DOMRect`, which with no size is a point. */
type Boxed = Observable | DOMRectReadOnly;

type Side = "above" | "below" | "left of" | "right of";

export type Placed =
  | { where: "on screen" }
  | { where: "clear of"; to: Boxed; toName: string }
  | { where: Side; just: boolean; to: Boxed; toName: string };

export interface ObservedCheck {
  of: Observable;
  name: string;
  /** What it should be; or, with `placed`, where. */
  state?: string;
  placed?: Placed;
  /** Left out, now. A number is the moment it becomes so, in milliseconds, and not before. */
  when?: number | "always" | "eventually";
}

/** The most that "just" leaves between two boxes, across as well as along. */
const JUST_PX = 16;
/** Layout lands on fractions of a pixel. */
const SLACK_PX = 0.5;

interface Box { left: number; top: number; right: number; bottom: number }

function boxOf(subject: Boxed, name: string): Box {
  const elem = "left" in subject && "bottom" in subject ? null : elementOf(subject as Observable);
  if (!elem) {
    if (!("left" in subject)) throw new Error(`${name} has no box: it is neither an element, a component, nor a DOMRect`);
    return subject as DOMRectReadOnly;
  }
  const box = elem.getBoundingClientRect();
  // Something hidden has a box of zeroes at the corner, which is above and left of nearly everything
  if (!elem.isConnected || !elem.checkVisibility() || box.width === 0 || box.height === 0) throw new Error(`${name} isn't drawn`);
  return box;
}

/** How far `box` is past each side of `to`; negative where it hasn't cleared that side. */
const gaps = (box: Box, to: Box): Record<Side, number> => ({
  above: to.top - box.bottom,
  below: box.top - to.bottom,
  "left of": to.left - box.right,
  "right of": box.left - to.right,
});

const say = ({ left, top, right, bottom }: Box): string =>
  `${[left, top].map(Math.round).join(",")} to ${[right, bottom].map(Math.round).join(",")}`;

function misplaced({ of, name, placed }: ObservedCheck & { placed: Placed }): string | null {
  const box = boxOf(of, name);

  if (placed.where === "on screen") {
    const { clientWidth, clientHeight } = document.documentElement;
    const inside = box.left >= -SLACK_PX && box.top >= -SLACK_PX
      && box.right <= clientWidth + SLACK_PX && box.bottom <= clientHeight + SLACK_PX;
    return inside ? null : `${name} is not on screen: ${say(box)}, in ${clientWidth} by ${clientHeight}`;
  }

  const to = boxOf(placed.to, placed.toName);
  const past = gaps(box, to);
  const holds = placed.where === "clear of"
    ? Object.values(past).some(gap => gap >= -SLACK_PX)
    : past[placed.where] >= -SLACK_PX && (!placed.just || Object.values(past).every(gap => gap <= JUST_PX + SLACK_PX));

  const relation = `${"just" in placed && placed.just ? "just " : ""}${placed.where}`;
  return holds ? null : `${name} is not ${relation} ${placed.toName}: ${name} ${say(box)}; ${placed.toName} ${say(to)}`;
}

const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

/** Lets a page finish moving: a box measured mid-transition is nowhere the claim is about. */
async function still(): Promise<void> {
  await pause(50);
  const ending = document.getAnimations().filter(animation => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)));
  await Promise.race([Promise.allSettled(ending.map(animation => animation.finished)), pause(2000)]);
}

/** Which checks don't hold in this page, in words; empty when all do. */
export async function unmetInPage(checks: ObservedCheck[]): Promise<string[]> {
  await still();
  return checks.flatMap(check => {
    if (check.placed) return misplaced({ ...check, placed: check.placed }) ?? [];
    return STATES[check.state as string](check.of) ? [] : `${check.name} is not ${check.state}`;
  });
}
