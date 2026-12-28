# The five states

Every claim in a run lands in exactly one of five states. This page says what each one means, why a claim is pending, and how to make it checkable.

![One document with a claim in each state, beside the run that marks them passing, indirect, shallow, pending and failing](states.png)

| Mark | State | What it means |
| --- | --- | --- |
| `✓` | passing | a test of this claim ran, checked what the call returned or did, and it agreed |
| `⊙` | indirect | the claim itself had no test; its perspectives carry the evidence, and they passed |
| `◐` | shallow | a test ran and the call didn't throw, but nothing it returned or did was checked |
| `○` | pending | the claim exists, but no test of it could be derived |
| `✗` | failing | a test of this claim ran, and the implementation disagreed |

The words that matter are **of this claim**. A test that runs the right function but checks something else is not a pass. It's a pending claim wearing a green badge, which is worse than no coverage, because nothing after it can tell the difference.

## Two kinds of weaker green

Indirect and shallow keep a weak green from wearing a strong badge. Neither fails a run.

**Indirect** is a claim in plain words with a concrete perspective under it. The perspective was checked and the claim wasn't. That's real evidence, since you chose the perspective to stand for the claim, but it isn't a test of the claim itself, so the run counts it apart.

**Shallow** is a claim whose only check is that nothing threw (`-> resolves`). The code ran, and it would stay green with the function's body deleted. `lldtdd lint` names these, and `run --fail-on-weak` fails on them. Both are your choice, because "this runs" may be all you mean.

## Why a claim is pending

In rough order of how often:

1. **The code isn't written.** A document written first is entirely pending. That's the right start, not a problem to fix.
2. **The claim isn't specific enough.** "Discounts apply at checkout, not at add-time" names a decision but nothing to measure. Give it a perspective.
3. **Nothing in the grammar or the module's shape reaches it.** [lldtdd Grammar](../GRAMMAR.md) is the whole list of what can be derived.
4. **It needs a browser and there isn't one.** A group marked `**browser:** true` runs in headless Chrome. With no Chrome or Chromium on `PATH` its claims stay pending, and the run says that's why.

## Making a claim checkable

A claim in plain words won't turn green by itself. "A transfer does not affect the source balance" would pass a no-throw check for any function that doesn't crash, so lldtdd leaves it pending. Give it one of:

- an outcome: ``- wrong password -> `AuthError` ``
- a call: ``- addItem("sess1", "sku-out") -> `CartError` ``
- a perspective: an indented bullet under it, carrying the check
- for a component, a perspective that ends by asking it something rather than reading its fields: `- new Subject({ timeout: 30 }) captures n then n.open() -> n leaves after 30ms`, or `n is just below b` in a browser ([Ending in an observation](../GRAMMAR.md#ending-in-an-observation))

`lldtdd lint` names the claims that can only ever be pending, so you don't have to find them in a run's output.
