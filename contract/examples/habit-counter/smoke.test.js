/**
 * Golden smoke tests for a Type A artifact.
 *
 * The server's headless validator loads artifact.html into a real browser page with a
 * MOCK forge bridge (no device, no persistence), then runs each exported test. This is
 * the contract the coding agent writes tests against; copy this shape.
 *
 * Harness (provided by the validator, imported here):
 *   loadArtifact({ storage, rejectWrites }) -> Promise<{ page, calls }>
 *     - storage:      initial key/value map the mock forge.storage reads from
 *     - rejectWrites: when true, every mutating call resolves { ok: false } (default false)
 *     - page:         a Playwright-like page for the loaded artifact
 *     - calls:        recorded bridge calls, e.g. calls.storage.set == [[key, value], ...]
 *
 * Each test is independent, fast, and checks one concept.
 */

import { loadArtifact } from "forge-smoke-harness";
import { test, expect } from "forge-smoke-runner";

test("renders 0 on first run", async () => {
  const { page } = await loadArtifact({ storage: {} });
  expect(await page.textContent("#count")).toBe("0");
});

test("renders the persisted count on load", async () => {
  const { page } = await loadArtifact({ storage: { count: 7 } });
  expect(await page.textContent("#count")).toBe("7");
});

test("increment updates the display and persists", async () => {
  const { page, calls } = await loadArtifact({ storage: { count: 0 } });
  await page.click("#increment");
  expect(await page.textContent("#count")).toBe("1");
  expect(calls.storage.set).toContainEqual(["count", 1]);
});

test("reset returns the count to 0 and persists", async () => {
  const { page, calls } = await loadArtifact({ storage: { count: 5 } });
  await page.click("#reset");
  expect(await page.textContent("#count")).toBe("0");
  expect(calls.storage.set).toContainEqual(["count", 0]);
});

test("survives a rejected save without crashing", async () => {
  // Mock forge.storage.set returns { ok: false }; the app must still update the UI.
  const { page } = await loadArtifact({ storage: { count: 0 }, rejectWrites: true });
  await page.click("#increment");
  expect(await page.textContent("#count")).toBe("1");
});
