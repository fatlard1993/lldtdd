# How tests are derived

Where a claim's test comes from, which module shapes are recognized without any help, and what to do when yours isn't one.

Derivation is offline. It never calls a model and never touches the network. A claim is checked by a rule you can read in [lldtdd Grammar](../GRAMMAR.md), or it is pending.

## From what you wrote

Most claims are checked because they say something concrete: a call with an outcome, or a perspective that holds one. That needs no pattern and works for any module.

```markdown
- does calling render() twice leave exactly one copy of the built structure?
  - render() then render() captures r -> r.elem.children.length === 1
```

What a claim like that describes is **intent**, and intent isn't in the source. "render() is idempotent" can't be read off an implementation: if `render()` had a double-append bug, reading the code would derive "render() appends", and pass. The check has to be written down, and a perspective is the place for it, next to its claim.

If a claim that matters to you isn't reached by any pattern, write the perspective. That isn't a workaround for a missing feature. It is the feature.

## From the module's shape

Some modules have a shape that says how to test them. lldtdd reads the module's syntax tree and derives:

| Shape | What it derives |
| --- | --- |
| CRUD schemas | create, update, dropped fields, default fields |
| Foreign keys | isolation, and listing by category |
| A module that is its own database (`init`, `write`, `db`) | write order, and recovery after a failed write |
| Caching fetch clients (HTTP-verb functions returning `isFetching` and a status) | `enabled`, `select` and cache behavior |
| Reactive classes built on `EventTarget` | subscribe, destroy, firing order |
| DOM component classes | construction, events, reactive options ([the toggle example](../examples/toggle.lld.md)) |
| Text transformers, pipelines and comparators | parsing, chained setup, before and after |
| CLI parsers, reactive derivations, `styled()` factories | see [Automatic derivation from module structure](../GRAMMAR.md#automatic-derivation-from-module-structure) |

A pattern has to earn its place in two ways:

- It fires only for a module that has the shape, judged from the source and not from the claim's wording.
- It works across wordings, component names and option names it has never seen. One that matches a single hand-written sentence doesn't belong.

## Never a guess

A claim that matches neither the grammar nor a shape stays **pending**. The same document and the same source derive the same suite, given the same capabilities.

The one thing that depends on the machine is whether a browser is there. Claims that need one stay pending without it, and the run names that as the reason. Two machines can differ in what they checked, never in what a green means.
