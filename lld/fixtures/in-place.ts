import { existsSync } from "fs";

/** True in a checkout and false in the copy of it that a mutant runs in, which has no .git. */
export function inCheckout(): boolean {
  return existsSync(".git") === true;
}
