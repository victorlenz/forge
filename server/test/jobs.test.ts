import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { GenerationJobService } from "../src/jobs/GenerationJobService";
import { JobStore } from "../src/jobs/JobStore";
import type { GenerateOutcome, Generator, SealedBundle, StageListener } from "../src/orchestrator/GenerateOrchestrator";
import type { Spec } from "../src/types";

const SPEC: Spec = {
  specVersion: 1,
  id: "water-tracker",
  name: "Water Tracker",
  type: "A",
  summary: "Count glasses of water.",
  requiredOutlets: ["storage"],
};

const BUNDLE: SealedBundle = {
  manifest: {
    name: "Water Tracker",
    icon: "💧",
    type: "A",
    bridgeApiVersion: 1,
    requiredOutlets: ["storage"],
    entry: "artifact.html",
    version: "1.0.0",
  },
  files: { "manifest.json": "{}", "artifact.html": "<html></html>" },
};

const HUGE_TTL = 60 * 60 * 1000;

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "forge-jobs-"));
}

/** A generator whose outcome and stage sequence are scripted, so job state is deterministic. */
class ScriptedGenerator implements Generator {
  readonly stagesSeen: string[] = [];

  constructor(private readonly outcome: GenerateOutcome) {}

  async generate(_spec: Spec, onStage?: StageListener): Promise<GenerateOutcome> {
    onStage?.({ stage: "generating", attempt: 1 });
    onStage?.({ stage: "checking", attempt: 1 });
    return this.outcome;
  }
}

/** Wait until a job reaches a terminal status, so tests don't race the detached run. */
async function settle(service: GenerationJobService, id: string): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const job = service.get(id);
    if (job && job.status !== "running") return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error("job never settled");
}

test("a succeeded job carries the sealed bundle", async () => {
  const store = await JobStore.open(await tempDir(), HUGE_TTL);
  const service = new GenerationJobService(store, new ScriptedGenerator({ ok: true, bundle: BUNDLE, attempts: 1 }));

  const job = await service.enqueue(SPEC);
  await settle(service, job.id);

  const settled = service.get(job.id)!;
  assert.equal(settled.status, "succeeded");
  assert.equal(settled.name, "Water Tracker");
  assert.deepEqual(settled.bundle, BUNDLE);
});

test("a failed job carries the errors and no bundle", async () => {
  const store = await JobStore.open(await tempDir(), HUGE_TTL);
  const errors = [{ code: "size", message: "too big" }];
  const service = new GenerationJobService(store, new ScriptedGenerator({ ok: false, errors, attempts: 3, failedAt: "SizeValidator" }));

  const job = await service.enqueue(SPEC);
  await settle(service, job.id);

  const settled = service.get(job.id)!;
  assert.equal(settled.status, "failed");
  assert.deepEqual(settled.errors, errors);
  assert.equal(settled.bundle, undefined);
});

test("jobs survive reopening the store from disk", async () => {
  const dir = await tempDir();
  const store = await JobStore.open(dir, HUGE_TTL);
  const service = new GenerationJobService(store, new ScriptedGenerator({ ok: true, bundle: BUNDLE, attempts: 1 }));

  const job = await service.enqueue(SPEC);
  await settle(service, job.id);
  await store.flush();

  const reopened = await JobStore.open(dir, HUGE_TTL);
  const rehydrated = reopened.get(job.id)!;
  assert.equal(rehydrated.status, "succeeded");
  assert.deepEqual(rehydrated.bundle, BUNDLE);
});

test("jobs older than the TTL are pruned on open", async () => {
  const dir = await tempDir();
  const store = await JobStore.open(dir, HUGE_TTL);
  const job = await store.create("water-tracker", "Water Tracker");

  // Reopen with a zero TTL: every existing job is now expired.
  const pruned = await JobStore.open(dir, 0);
  assert.equal(pruned.get(job.id), undefined);
  assert.deepEqual(await fs.readdir(dir), []);
});
