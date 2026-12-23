# Observed Fixture
> lld/fixtures/toast.js

A document whose checks end by asking the component something. `lld/pipeline.lld.md` runs this one:
the first claim holds, and the other two can't be read as they stand, so neither may be reported as
checked.

## A toast takes itself down

- it goes four seconds after it appears, unless it is told to stay
  - new Subject() captures going then new Subject({ timeout: 0 }) captures kept → going leaves after 4s && kept stays

## A check with a slip in it

- it is gone once it is removed
  - new Subject() captures n then n.elem.remove() → n is gonne

## A place, asked of a document that is never laid out

- it shows where it can be seen
  - new Subject() captures n → n is on screen
