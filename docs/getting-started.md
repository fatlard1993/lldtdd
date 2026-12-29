# Your first document

This page takes one small design from a document with no code to a run that checks all of it: what each run prints, what a surviving mutation is telling you, and what happens when someone changes the code later.

You need [Bun](https://bun.sh), on Linux or macOS, and lldtdd in the project:

```bash
bun add -d lldtdd
```

## Write the design

Start with the decisions. Shipping is a flat rate per country, free from $50. Save this as `shipping.lld.md`:

```markdown
# Shipping
> shipping.ts

A quote depends on the order's total and where it goes, never on the basket.

## Quotes
**method:** `quote`

- the free shipping line is inclusive // "free from $50" has to be true at exactly $50
  - quote(5000, "US") -> 0
- an order under the line pays its country's flat rate, however close it gets // no sliding scale to explain at checkout
  - quote(4999, "US") -> 599
  - quote(1, "US") -> 599
```

The parts:

- `> shipping.ts` is the module the document describes. It doesn't have to exist yet.
- Each bullet is a claim: a decision, in words. What follows ` // ` is the reason, for the reader.
- Each indented bullet is a perspective: the claim made concrete enough to check.
- `**method:**` names the function the group is about.

Now run it, with no code written:

```bash
bunx lldtdd run shipping.lld.md
```

![The first run: every claim marked with an empty circle, a note that shipping.ts was not found, and 5 pending](first-run.png)

Everything is pending, and the run exits 0. That's the right state for a design whose code isn't written. Commit the document now, and its history starts with the intent.

## Write the code

Save this as `shipping.ts`:

```ts
const FREE_FROM = 5000;
const FLAT_RATES: Record<string, number> = { US: 599, CA: 899 };

/** What shipping an order costs, in cents, from its total in cents and the country it goes to. */
export function quote(total: number, country: string): number {
  const rate = FLAT_RATES[country];
  if (rate === undefined) throw new RangeError(`no shipping to ${country}`);
  return total >= FREE_FROM ? 0 : rate;
}
```

Run it again:

![The second run: the claims pass, and one mutation survived: the guard in quote() could be removed and no claim would notice](surviving-mutation.png)

Both claims hold. Then the run made small breaks in the code, one at a time, and checked whether any claim noticed. One got through: with the guard deleted, every claim still passes.

## Decide what the mutation is asking

A surviving mutation is a question, not a failure, and the run still exits 0. Here it asks: is refusing an unlisted country a decision, or an accident of how this was written?

It's a decision, so add it to the end of the document:

```markdown
- a country with no rate is refused, not quoted as free // an unset price must never read as zero
  - quote(5000, "FR") -> `RangeError`
```

![The finished document beside its run: all three claims pass, and no mutation survives](run.png)

If it had been an accident, leaving the document silent would have been fine too. [What belongs in a document](../README.md#what-belongs-in-a-document) has the three questions that settle it.

## When the code drifts

Months later someone tidies `>=` into `>`:

![A run after the change: the free shipping line's claim fails, expecting 0 and receiving 599](regression.png)

The run exits 1, and what failed is a sentence about the design, with its reason beside it. Either the code is wrong, or the design has changed. If it's the design, change the document and say why in the commit.

## Keep it running

Add a run to CI beside your tests. With no pattern, it finds every `.lld.md` in the project:

```bash
bunx lldtdd run
```

If a document describes DOM component classes, add `@happy-dom/global-registrator`: they need a real `document`. Their tests are written to `.lldtdd-tmp/` in your project while they run, so add that to your `.gitignore`. It is removed when a run ends, Ctrl-C included, but a `SIGKILL` or a power cut can strand it. Nothing else is needed.

## Where to go next

- [Examples](../examples/): five documents with their code and what running them prints.
- [The five states](states.md): what each mark in a run means, and why a claim is pending.
- [lldtdd Grammar](../GRAMMAR.md): everything a claim can say.
- [Writing LLD prose](../STYLE.md): making it read like a decision.
