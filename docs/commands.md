# Commands

Every command and flag, what makes a run fail, which commands run your code, and the environment variables.

```bash
lldtdd run [-v|--verbose] [--no-mutate] [--fail-on-pending] [--fail-on-weak] [path...]
                                         Run assertions + drift + mutation (default: **/*.lld.md)
lldtdd lint [--execute] [path...]        Check LLD files for structure and style issues
lldtdd suggest [--apply] [--execute] <file>
                                         Show (or apply) auto-inferred method decorations
lldtdd drift <file.lld.md>               Detect structural changes that may invalidate claims
lldtdd mutate <file.lld.md>              Find claims that don't catch real implementation bugs
lldtdd help                              Show every command and flag
lldtdd <command> -h|--help               Show one command's help
```

Bare `lldtdd` is `lldtdd run`: it runs, and mutates, every document in the tree. There is no read-only default.

An unrecognized command exits 1, and so does an unrecognized flag. Every flag is boolean, so a typo like `--no-mutat` would otherwise run the very pass you meant to skip.

## Which files

- With no path, `run` and `lint` take `**/*.lld.md`, skipping `node_modules/` and any `fixtures/` directory. Fixture documents exist to be run by something else, and some are broken on purpose.
- A directory means everything under it: `lldtdd run docs` is `docs/**/*.lld.md`, with the same directories skipped.
- A file you name is always taken, even one under `fixtures/`.
- `run` and `lint` take any number of paths, globs among them, and exit by the worst of the documents they find: `lldtdd run lld/*.lld.md` reads the same files whether or not your shell expands it. A path that isn't there stops the command before anything runs.
- `suggest`, `drift` and `mutate` take one document. A second is refused, not left out.

## run

Checks every claim, then does two more passes:

- **Drift**, for a module changed since `HEAD`: did a function's signature or structure change under the claims that name it?
- **Mutation**, once the claims pass: is there a small break in the code that no claim would notice?

`--verbose` (or `-v`) shows the test derived for each claim: where it came from, the call, and the kind of assertion. `--no-mutate` skips the mutation pass, which is the slow part.

### What makes a run fail

`run` exits non-zero for exactly four reasons:

| Reason | When |
| --- | --- |
| a claim it could check came out false | always |
| a line is written like a claim or an annotation, and can't be read as one | always |
| a claim is pending | only with `--fail-on-pending` |
| a claim's only green is a no-throw check | only with `--fail-on-weak` |

The second is a `* ` bullet, a check above the first group, an annotation missing its backticks, and [the rest of that list](../GRAMMAR.md#lines-that-cant-be-read). Passing over one would report a check that was never made, so the run names its line and what to write instead. `lint` reports the same lines as errors, `mutate` won't start until they are fixed, and `drift` names them.

The two flags are ratchets, for a set of documents that has reached no pending claims, or no weak ones, and wants to stay there. Left off, they change nothing: pending is the right state for a document written before its code, and "this runs" may be all a claim means.

Drift findings and surviving mutations are printed, and never fail a run. They mean a person should look, and a document may be silent about a behavior on purpose. Failing the build on that would push you toward claims whose only job is to kill a mutant, which is the coverage-shaped writing an LLD is meant to be an alternative to.

## mutate

`lldtdd mutate <file>` runs the mutation pass alone and lists every mutant. Unlike `run`, it exits non-zero when one survives.

The two have different jobs. `run` is the build gate, so it answers only what a build can act on: is anything it checked false? `mutate` is an audit you ask for, and its exit code lets you hold one document to that standard without holding every document to it.

A mutant that fails to load is counted on its own line, never as killed: nothing caught it.

## drift

![lldtdd drift: addItem changed, its parameters before and after, and the five claims that call it](drift.png)

`lldtdd drift <file>` compares the module with `HEAD` and lists the functions whose shape changed, then the claims that name them. The claims above still pass. The finding says which ones to reread, now that the function under them is a different shape.

A module that isn't committed yet has nothing to compare with, and the command says so rather than reporting no drift.

## lint

![lldtdd lint naming two claims by line: one that can only ever be pending, and one that passes on no-throw only](lint.png)

`lldtdd lint` reads documents without running them. It names a missing title or module pointer, lines it can't read, claims that can only ever be pending, claims whose only check is that nothing threw, and claims that would stop being checked if they were reworded. Errors exit 1; warnings don't.

## suggest

`lldtdd suggest <file>` shows which `**method:**` annotation each group could take, and which groups it can't work out. `--apply` writes the ones it is sure of.

## Which commands run your code

`run` and `mutate` import the module under test and run what the document says. `lint`, `suggest` and `drift` only read, unless you pass `--execute` to `lint` or `suggest`, which loads the module for sharper inference.

**Review a `.lld.md` the way you would review source**, above all one that arrives in a pull request. [Security](../SECURITY.md) has the whole trust model.

## Environment

None of these is needed.

| Variable | What it does |
| --- | --- |
| `NO_COLOR` | Turns color off. It is also off when the output isn't a terminal. |
| `LLDTDD_DEBUG=1` | On an error, prints the stack trace instead of one line. |
| `LLDTDD_DEBUG_GEN=<path>` | Writes the last generated `bun:test` file to `<path>`, to see what a claim became. Overwritten by each document. |
| `LLDTDD_MUTATION_CONCURRENCY` | How many mutants to test at once. Half the CPUs by default, at most 4. Set it to 1 for one at a time. |
