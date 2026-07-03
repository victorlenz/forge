import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium, type Browser } from "playwright";
import { SmokeHarness } from "../src/validation/smoke/SmokeHarness";

const GOLDEN_DIR = path.resolve(__dirname, "../../contract/examples/habit-counter");
const goldenHtml = fs.readFileSync(path.join(GOLDEN_DIR, "artifact.html"), "utf8");
const goldenSmoke = fs.readFileSync(path.join(GOLDEN_DIR, "smoke.test.js"), "utf8");

let browser: Browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser.close(); });

test("golden habit-counter passes all its smoke assertions", async () => {
  const issues = await new SmokeHarness(browser).run(goldenHtml, goldenSmoke);
  assert.deepEqual(issues, [], `expected no issues, got: ${JSON.stringify(issues)}`);
});

test("an artifact that never persists fails the persistence assertions", async () => {
  // Same UI, but increment/reset update the display without calling forge.storage.set — so the
  // `calls.storage.set` assertions must fail while the render-only assertions still pass.
  const notPersisting = goldenHtml
    .replace("await saveCount(count);", "/* forgot to persist */")
    .replace("await saveCount(count);", "/* forgot to persist */");

  const issues = await new SmokeHarness(browser).run(notPersisting, goldenSmoke);
  assert.ok(issues.length >= 2, `expected failures, got: ${JSON.stringify(issues)}`);
  assert.ok(issues.every((i) => i.code === "smoke_failed"));
  assert.ok(issues.some((i) => i.message.includes("increment")));
});

test("an artifact that throws on load surfaces a smoke failure, not a pass", async () => {
  const throwsOnLoad = goldenHtml.replace(
    "const STORAGE_KEY = \"count\";",
    "const STORAGE_KEY = \"count\"; throw new Error(\"boom\");",
  );
  const issues = await new SmokeHarness(browser).run(throwsOnLoad, goldenSmoke);
  assert.ok(issues.length > 0, "a throwing artifact must not pass silently");
});

test("malformed smoke source is reported, not thrown", async () => {
  const issues = await new SmokeHarness(browser).run(goldenHtml, "this is ) not ( valid javascript {");
  assert.equal(issues.length, 1);
  assert.equal(issues[0]?.code, "smoke_unloadable");
});
