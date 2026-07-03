import assert from "node:assert/strict";
import { test } from "node:test";
import type { Spec } from "../src/types";
import { enumeratedCount, patternEnumeration } from "../src/typeb/callBlocker";
import { CallBlockerBudgetValidator } from "../src/validation/validators/CallBlockerBudgetValidator";
import type { ArtifactBundle } from "../src/workspace/ArtifactBundle";

/** Minimal in-memory bundle so the validator can be tested without a workspace on disk. */
class FakeBundle implements ArtifactBundle {
  constructor(private readonly files: Record<string, string>) {}
  async read(relPath: string): Promise<string | null> {
    return relPath in this.files ? this.files[relPath]! : null;
  }
  async has(relPath: string): Promise<boolean> {
    return relPath in this.files;
  }
  async byteSize(relPath: string): Promise<number | null> {
    return relPath in this.files ? Buffer.byteLength(this.files[relPath]!) : null;
  }
  async list(): Promise<string[]> {
    return Object.keys(this.files);
  }
}

const callBlockerSpec: Spec = {
  specVersion: 1,
  id: "spam-blocker",
  name: "Spam Blocker",
  type: "B",
  summary: "Block spam patterns.",
  requiredOutlets: ["callBlocker"],
};

function configJson(...patterns: string[]): string {
  return JSON.stringify({ configVersion: 1, rules: patterns.map((pattern) => ({ pattern })) });
}

async function runOn(files: Record<string, string>, spec: Spec = callBlockerSpec) {
  return new CallBlockerBudgetValidator().run({ spec, bundle: new FakeBundle(files), bridgeApiVersion: 1 });
}

test("patternEnumeration is 10^(wildcards)", () => {
  assert.equal(patternEnumeration("1234"), 1);
  assert.equal(patternEnumeration("+9180XXX123"), 1000);
  assert.equal(enumeratedCount({ configVersion: 1, rules: [{ pattern: "8XX" }, { pattern: "9X" }] }), 110);
});

test("accepts a config within the budget", async () => {
  const result = await runOn({ "config.json": configJson("+9180XXXX123", "12345") }); // 10^4 + 1
  assert.deepEqual(result, { ok: true, errors: [] });
});

test("rejects a config that enumerates over budget", async () => {
  const result = await runOn({ "config.json": configJson("+9180XXXXXX") }); // 10^6 > 10^5
  assert.equal(result.ok, false);
  assert.equal(result.errors[0]?.code, "enumeration_over_budget");
});

test("sums across rules to exceed the budget", async () => {
  // Six patterns of 10^5 wildcards each sum to 6*10^5, over the 10^5 limit even though none alone is.
  const wildcard5 = "8XXXXX"; // 10^5
  const result = await runOn({ "config.json": configJson(wildcard5, wildcard5, wildcard5, wildcard5, wildcard5, wildcard5) });
  assert.equal(result.ok, false);
});

test("skips non-call-blocker Type B and all Type A", async () => {
  const typeA: Spec = { ...callBlockerSpec, type: "A", requiredOutlets: ["storage"] };
  assert.deepEqual(await runOn({ "artifact.html": "<html></html>" }, typeA), { ok: true, errors: [] });

  const otherTypeB: Spec = { ...callBlockerSpec, requiredOutlets: ["storage"] };
  assert.deepEqual(await runOn({ "config.json": configJson("+9180XXXXXX") }, otherTypeB), { ok: true, errors: [] });
});
