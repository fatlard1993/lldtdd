# Repeated Fixture
> lld/fixtures/subject.ts

A document with one false check under two claims, and a true one beside them. `lld/run.lld.md` runs
this one to check that each claim gets its own verdict. The repetition is the point here; in a real
document it is noise (see STYLE.md).

## Doubling

**method:** `double`

- doubling is an arithmetic transform of its argument
  - double(2) → 5
- doubling is the same whoever asks
  - double(2) → 5
- doubling nothing is nothing
  - double(0) → 0
