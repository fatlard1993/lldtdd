// docs/getting-started.md's document and code, read out of the page itself, so the runs a reader is shown are runs of
// what the reader was told to write.

import { fileURLToPath } from "node:url";

const PAGE = fileURLToPath(new URL("../docs/getting-started.md", import.meta.url));

export interface Walkthrough {
  /** shipping.lld.md as first written. */
  firstDraft: string;
  /** The same with the claim the surviving mutation led to. */
  document: string;
  /** shipping.ts. */
  code: string;
  /** shipping.ts after the slip the page ends on. */
  slipped: string;
}

export async function readWalkthrough(): Promise<Walkthrough> {
  const page = await Bun.file(PAGE).text();
  const fences = (language: string) =>
    [...page.matchAll(new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\`$`, "gm"))].map(([, text]) => text);
  const [firstDraft, addedClaim] = fences("markdown");
  const [code] = fences("ts");
  if (!firstDraft || !addedClaim || !code) {
    throw new Error("docs/getting-started.md should hold a document, a claim added to it, and a module");
  }

  const slipped = code.replace("total >= FREE_FROM", "total > FREE_FROM");
  if (slipped === code) throw new Error("docs/getting-started.md's module no longer has the >= its last step changes");

  return { firstDraft, document: firstDraft + addedClaim, code, slipped };
}
