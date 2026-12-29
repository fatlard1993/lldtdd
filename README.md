# lldtdd

Design documents that run: write down what the code should do and why, then check the code against it.

<p align="center"><a href="https://fatlard1993.github.io/lldtdd/"><img src="docs/read-the-docs.svg" alt="Read the docs at fatlard1993.github.io/lldtdd" width="360"></a></p>

![A design document for shipping prices, and beside it the run that checks it: each claim with its evidence under it, 4 passed](docs/run.png)

## Why

An LLD (Low Level Design) document is a versioned design contract for one slice of a project: what it should do, what was decided, and what would surprise someone building it naively. You write it before the code.

Most design documents are true on the day they're written. Nothing tells you when the code stops agreeing. Tests do notice, but they say what the code does, not what was chosen or why.

|  | a design document | a unit test | an LLD |
| --- | --- | --- | --- |
| Says what was decided, and why | yes | rarely | yes |
| Can be written before the code | yes | yes | yes, and it's pending until the code exists |
| Notices when the code disagrees | no | yes | yes |
| Its history is | edits to a page | edits to the code | the design's decisions, one commit each |

**A change to an LLD is a design decision, not a bug fix.** Its commit message says why the vision changed, so the document's git log is the history of the design.

## What a document looks like

This is the real `examples/auth.lld.md`. Run it yourself to see it pass:

```markdown
# Auth Service
> examples/auth.ts

Passwords are never returned or stored in tokens. Tokens are time-bounded. Failed attempts are tracked per user, not per session.

## Login
**method:** `login`

- wrong password -> `AuthError` // the error does not distinguish wrong password from unknown email
- unknown email -> `AuthError` // same error as wrong password, by design
- locked account -> `AuthError` regardless of whether the password would have been correct
- repeated failed attempts lock the account, so brute-force guessing can't run indefinitely
  - 5 x login("user@example.com", "wrongpass") -> `AuthError("account locked")`

## Security invariants
**method:** `login`
**beforeEach:** `_reset()`

- the token never contains the raw password used to obtain it
  - login("user@example.com", "password123") captures result -> result.token does not contain "password123"
- tokens expire; they are not valid indefinitely
  - login("user@example.com", "password123") captures result -> result.expiresAt is within 24 hours from now

## Token validation
**method:** `validateToken`
**beforeEach:** `_reset()`

A token carries its own proof. Validation re-signs the payload and compares, so it needs no session
store and no round trip -- which is the reason the signature is part of the token rather than a
record on the server.

- a token issued by login validates, and identifies the user it was issued to // the signature makes the token self-verifying; nothing is looked up
  - login("user@example.com", "password123") captures issued then validateToken(issued.token) captures claims -> claims.userId === "u1"
- a missing token is rejected as an invalid token, not as a crash // callers handle one error type; they never see a TypeError from indexing nothing
  - validateToken(null) -> `InvalidTokenError`
```

- `> examples/auth.ts` is the module it describes.
- A bullet is a **claim**: one decision. What follows ` // ` is the reason.
- An indented bullet is a **perspective**: the claim above it, made concrete enough to check. A claim in plain words with nothing concrete stays pending.

More in [Examples](examples/), each with its code and what running it prints, and in [Your first document](docs/getting-started.md).

## What it does

### Starts before the code

```
commit the document   the intent is written down, every claim pending
write the code        claims go from pending to passing
a claim fails         the code has drifted from the intent
the document changes  the vision changed: the commit says why
```

When every claim in a document passes, you built what you said you'd build.

More in [Your first document](docs/getting-started.md).

### Says how much each green is worth

![One document with a claim in each of the five states, beside the run that marks them passing, indirect, shallow, pending and failing](docs/states.png)

Pass and fail aren't enough. A claim nothing could check is pending, not passed. One whose only check is that nothing threw is marked as that. One proved through its perspectives is counted apart from one proved directly.

More in [The five states](docs/states.md).

### Finds what the document doesn't notice

![A run whose claims pass, with one surviving mutation: a guard in quote() could be removed and no claim would notice](docs/surviving-mutation.png)

Once the claims pass, lldtdd breaks the code in small ways and runs them again. A break no claim catches is a question for you: is that behavior a decision nobody wrote down?

More in [Your first document](docs/getting-started.md#decide-what-the-mutation-is-asking).

### Notices the code moving under it

![lldtdd drift: addItem changed, its parameters before and after, and the five claims that call it](docs/drift.png)

When a function changes shape, drift lists the claims that name it, even while they still pass.

More in [Commands](docs/commands.md#drift).

### Never guesses

Tests are derived offline, from the grammar and from the shape of your module: no model, no network, no API key. The same document and source give the same suite. You never annotate production code for it.

More in [How tests are derived](docs/derivation.md).

## What belongs in a document

Three questions. All three must be yes.

1. Does this claim express a **decision** that shaped the design?
2. Would a developer implementing naively **get this wrong**?
3. Would a future developer reading only this file understand **what was chosen and what was rejected**?

If any answer is no, it belongs in a unit test.

More in [Writing LLD prose](STYLE.md).

## Get it

Needs [Bun](https://bun.sh), on Linux or macOS. It runs TypeScript directly and generates `bun:test` files, so there is no Node build and won't be one.

```bash
bun add -d lldtdd
bunx lldtdd run
```

`run` exits non-zero only when a claim it checked is false, or a line written as one can't be read, so it can go in CI from the first day.

**An `.lld.md` file is executable input.** Running a document runs code: its claims call your module, and its steps run as written. That is the same trust you give a `Makefile` or a test file. **Review a `.lld.md` the way you would review source, especially one arriving in a pull request.** `lint`, `suggest` and `drift` only read, unless you pass `--execute`. More in [Security](SECURITY.md).

## Learn more

Every page, also as a site at [fatlard1993.github.io/lldtdd](https://fatlard1993.github.io/lldtdd/):

- [Your first document](docs/getting-started.md): from an empty file to a checked design, one run at a time.
- [Examples](examples/): five documents, the code each describes, and what running it prints.
- [Commands](docs/commands.md): every command and flag, exit codes, and environment variables.
- [The five states](docs/states.md): what each mark means, and why a claim is pending.
- [How tests are derived](docs/derivation.md): from what you wrote, and from the shape of your module.
- [lldtdd Grammar](GRAMMAR.md): everything a claim can say.
- [Writing LLD prose](STYLE.md): making a document read like a decision, not a description.
- [Security](SECURITY.md): what running a document runs, and whose documents to trust.

## Working on lldtdd

```bash
git clone https://github.com/fatlard1993/lldtdd.git && cd lldtdd && bun install
bun run src/cli.ts run examples   # in place of `bunx lldtdd`
```

`bun test` runs the tests, `bun run typecheck` the types, and `bun run src/cli.ts run` lldtdd's own documents, in `lld/` and `examples/`. `bun run build:site` builds the docs site into `site/build`, running each example for its page. `bun run screenshots` retakes the docs' pictures from real runs, and `bun run screenshots drift` only that one; it needs Chrome.

## License

MIT, see [LICENSE](LICENSE).
