# In-Place Fixture
> lld/fixtures/in-place.ts

A document whose claim holds only in the project itself. `lld/run.lld.md` runs it to check that its
mutants are reported as not measured, since the claim would fail for every one of them.

## Being a checkout

**method:** `inCheckout`

- inCheckout() → true
