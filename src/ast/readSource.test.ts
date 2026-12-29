import { describe, it, expect, beforeAll } from "bun:test";
import { generateApiFromTypes } from "./morphExtractors.ts";
import { readTypes } from "./readSource.ts";
import { compareSourcesForDrift } from "../drift.ts";
import { warmTsMorph, WARMUP_TIMEOUT_MS } from "../testWarmup.ts";

beforeAll(warmTsMorph, WARMUP_TIMEOUT_MS);

describe("reading a module's types", () => {
  it("knows the standard library's, which no annotation spells out", () => {
    const api = generateApiFromTypes("export const names = list => Object.keys(list).map(n => n.trim());", true);
    expect(api).toContain("-> string[]");
  });

  it("sees a return type change that is only inferred", () => {
    const changes = compareSourcesForDrift("export const f = () => [1].map(String);", "export const f = async () => [1].map(String);", [], "js");
    expect(JSON.stringify(changes)).toContain("Promise<string[]>");
  });

  it("reads each module alone, with nothing left of the one before", () => {
    readTypes("const shared = 1;", "ts");
    const read = readTypes("const other = shared;", "ts");
    expect(read.getVariableDeclarationOrThrow("other").getType().getText()).not.toBe("number");
  });
});
