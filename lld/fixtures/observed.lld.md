# Observed Fixture
> lld/fixtures/toast.js

A document whose checks end by asking the component something. `lld/pipeline.lld.md` runs this one:
the first claim holds, and the second can't be read as it stands, so it may not be reported as checked.

## A toast takes itself down

- it goes four seconds after it appears, unless it is told to stay
  - new Subject() captures going then new Subject({ timeout: 0 }) captures kept → going leaves after 4s && kept stays

## A check with a slip in it

- it is gone once it is removed
  - new Subject() captures n then n.elem.remove() → n is gonne
