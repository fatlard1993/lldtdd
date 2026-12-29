# Run Contract
> src/run.ts

**mutate:** false

The `run` command is the primary entry point. It executes the full pipeline -- translating claims,
generating tests, running them, checking drift, and running mutation testing -- in one invocation.
One question decides the exit code: is anything this document claims known to be false, or never read?
Drift and surviving mutations are reported alongside, but neither fails the run -- both are signals
that a human has to weigh, not verdicts the tool is entitled to reach on its own.

Every claim below runs a real document from `lld/fixtures/` and inspects the outcome. These are
the contracts a caller wires into CI, so leaving them as prose the tool could not check would be
the wrong place to be relaxed about it.

This document sets `**mutate:** false`. Each claim here already drives a full pipeline, so
mutating `src/run.ts` would re-run all of them once per mutant -- and what those mutants flip is
orchestration and reporting, which these claims verify end-to-end anyway. The cost is minutes; the
information is close to nothing. `src/run.ts` is still covered by the claims themselves and by
`src/run.test.ts`.

## A passing suite exits zero

**method:** `runDocument`

- when every verified claim holds, the process exits 0 -- drift findings do not change that, however many there are
  - runDocument("lld/fixtures/passing.lld.md") captures r → r.exitCode === 0
  - runDocument("lld/fixtures/passing.lld.md") captures r → r.failed === 0

## A claim carried entirely by its perspectives is a success, reported apart from a direct pass

**method:** `runDocument`

- a bare prose claim with a concrete perspective under it has no test of its own; the perspective carries the evidence, and that is a legitimate way to verify the claim -- the author wrote the perspective, so the author decided it operationalises the parent
  - runDocument("lld/fixtures/indirect.lld.md") captures r → r.indirect === 1
- it is not the same evidence as a test of the claim itself, so it is counted separately rather than folded into the passing total; a reader deciding whether to trust a green document can see the difference
  - runDocument("lld/fixtures/indirect.lld.md") captures r → r.passed === 1
- being indirect never fails a run -- collapsing the distinction would have been safe for the exit code and dishonest in the report, so the report is where the distinction lives
  - runDocument("lld/fixtures/indirect.lld.md") captures r → r.exitCode === 0
  - runDocument("lld/fixtures/indirect.lld.md") captures r → r.failed === 0

## A failing suite exits non-zero

**method:** `runDocument`

- when a claim fails, the process exits non-zero to signal to the calling environment that the document is incomplete or the implementation has diverged
  - runDocument("lld/fixtures/failing.lld.md") captures r → r.exitCode === 1
- the failure is counted, not just signalled -- a caller can see how much came out false without parsing the output
  - runDocument("lld/fixtures/failing.lld.md") captures r → r.failed === 1

- the same check under two claims is two verdicts; when it is false both claims fail, and the claims beside them keep their own results
  - runDocument("lld/fixtures/repeated.lld.md") captures r → r.failed === 4 && r.passed === 1

## A line that can't be read fails the run

**method:** `runDocument`

A pending claim is one the tool read and can't check yet, and the run lists it. A `* ` bullet, or an
annotation missing its backticks, used to be no claim at all: nothing counted it, and the document
passed. That is a green for a check nobody made, so the run stops being one.

- a line written like a claim that the parser has no reading for fails the run, though every claim it did read holds
  - runDocument("lld/fixtures/unread.lld.md") captures r → r.exitCode === 1 && r.failed === 0 && r.passed === 1
- it is counted on its own, since nothing was found false
  - runDocument("lld/fixtures/unread.lld.md") captures r → r.unread === 1

## Mutation testing runs automatically after a passing suite

**method:** `runDocumentWithMutations`

- `run` does not require a separate `mutate` invocation -- if all tests pass, mutation testing runs automatically to check the strength of the claims
  - runDocumentWithMutations("lld/fixtures/weak.lld.md") captures r → r.survivingMutations === 1

## Surviving mutations are advisory, not a build failure

**method:** `runDocumentWithMutations`

The alternative was tried and rejected. Failing the build on surviving mutations pressures authors
into adding claims whose only purpose is to kill a mutant, which is coverage-shaped writing and
the opposite of what an LLD is for. A document is allowed to be deliberately silent about a
behavior, and `lld/fixtures/weak.lld.md` is that case in miniature.

- a surviving mutation says no claim in the document would notice that change to the implementation; that is worth surfacing, but it is not the same as a claim being wrong, so it does not fail the run
  - runDocumentWithMutations("lld/fixtures/weak.lld.md") captures r → r.exitCode === 0

## A mutant that could not run is counted separately from one that was caught

**method:** `runDocumentWithMutations`

- a mutant that fails to load has not been caught by anything; reporting it as caught would claim strength the run has no evidence for, so it is tracked on its own
  - runDocumentWithMutations("lld/fixtures/weak.lld.md") captures r → r.erroredMutations === 0

## A mutant never runs in the project

**method:** `runDocumentWithMutations`

A mutant is the module with something wrong in it, and what goes wrong may be where it saves. Run in the
project, one of them writes over a real file, and cleaning up afterwards can't bring that back. Each runs
in a throwaway copy instead, which costs a second or so to make.

A copy is not quite the project: it has no `.git`, for one. Claims that hold only in the project itself
would fail in the copy for every mutant, and each would be scored as caught, so they are tried there
unchanged first.

- a document whose claims fail in an unchanged copy has no mutants run, and is counted as unmeasured rather than strong
  - runDocumentWithMutations("lld/fixtures/in-place.lld.md") captures r → r.passed === 1 && r.unmutated === 1
- that is the tool's limit and not a false claim, so the run still passes
  - runDocumentWithMutations("lld/fixtures/in-place.lld.md") captures r → r.exitCode === 0

## Drift is checked as part of every run

**method:** `runDocument`

Drift is informational. It surfaces divergence so the author can decide whether to update the
document or revert the code, and it never causes a non-zero exit on its own -- the same judgment
as surviving mutations. The tool can see that something moved; it cannot see whether the document
or the code is the thing that should change.

The outcome carries `hadDrift` for exactly that reason: a caller that wants to gate on drift can,
but it has to choose to, and the choice stays visible in the caller's config rather than buried
in this tool's exit code.

- running `lldtdd run` always includes drift detection -- callers do not need to invoke `drift` separately to keep the document current
  - runDocument("lld/fixtures/passing.lld.md") captures r → r.hadDrift === false
