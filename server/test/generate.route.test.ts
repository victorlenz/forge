import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildApp } from "../src/api/server";
import { GenerationJobService } from "../src/jobs/GenerationJobService";
import { JobStore } from "../src/jobs/JobStore";
import type { GenerateOutcome, Generator, SealedBundle, StageListener } from "../src/orchestrator/GenerateOrchestrator";
import type { Spec } from "../src/types";
import { SchemaSet } from "../src/validation/SchemaSet";

const SECRET = "test-secret";
const schemas = SchemaSet.load(path.resolve(__dirname, "../../contract"));

const VALID_SPEC = {
  specVersion: 1,
  id: "water-tracker",
  name: "Water Tracker",
  type: "A",
  summary: "Count glasses of water per day.",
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

/** A generator that only resolves when released, so a job can be observed mid-flight. */
class GatedGenerator implements Generator {
  readonly started: Promise<void>;
  private readonly gate: Promise<void>;
  private releaseStarted!: () => void;
  private openGate!: () => void;

  constructor() {
    this.started = new Promise((resolve) => (this.releaseStarted = resolve));
    this.gate = new Promise((resolve) => (this.openGate = resolve));
  }

  finish(): void {
    this.openGate();
  }

  async generate(_spec: Spec, onStage?: StageListener): Promise<GenerateOutcome> {
    onStage?.({ stage: "generating", attempt: 1 });
    this.releaseStarted();
    await this.gate;
    return { ok: true, bundle: BUNDLE, attempts: 1 };
  }
}

async function harness(generator: Generator): Promise<{ base: string; close: () => Promise<void> }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "forge-route-"));
  const jobs = new GenerationJobService(await JobStore.open(dir, 60_000), generator);
  const app = buildApp({
    deviceSecret: SECRET,
    chatProvider: { name: "stub", send: async () => "" },
    specService: {} as never,
    jobs,
    proxyService: {} as never,
    schemas,
  });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise((r) => server.close(() => r(undefined))),
  };
}

function post(base: string, spec: unknown): Promise<Response> {
  return fetch(`${base}/generate`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forge-device-secret": SECRET },
    body: JSON.stringify({ spec }),
  });
}

function getJob(base: string, id: string): Promise<Response> {
  return fetch(`${base}/jobs/${id}`, { headers: { "x-forge-device-secret": SECRET } });
}

test("POST /generate returns 202 with a job id without waiting for the build", async () => {
  const generator = new GatedGenerator();
  const { base, close } = await harness(generator);
  try {
    const res = await post(base, VALID_SPEC);
    assert.equal(res.status, 202);
    const body = (await res.json()) as { jobId: string };
    assert.ok(body.jobId, "response carries a jobId");

    await generator.started; // the build is running while the request already returned
    const running = await (await getJob(base, body.jobId)).json();
    assert.equal(running.status, "running");
    assert.equal(running.name, "Water Tracker");

    generator.finish();
  } finally {
    await close();
  }
});

test("GET /jobs/:id serves the bundle once the build succeeds", async () => {
  const generator = new GatedGenerator();
  const { base, close } = await harness(generator);
  try {
    const { jobId } = (await (await post(base, VALID_SPEC)).json()) as { jobId: string };
    await generator.started;
    generator.finish();

    let body: { status: string; bundle?: unknown } = { status: "running" };
    for (let i = 0; i < 100 && body.status === "running"; i++) {
      body = await (await getJob(base, jobId)).json();
      if (body.status === "running") await new Promise((r) => setTimeout(r, 5));
    }
    assert.equal(body.status, "succeeded");
    assert.deepEqual(body.bundle, BUNDLE);
  } finally {
    await close();
  }
});

test("POST /generate rejects an invalid spec with 400", async () => {
  const { base, close } = await harness(new GatedGenerator());
  try {
    const res = await post(base, { id: "x" });
    assert.equal(res.status, 400);
  } finally {
    await close();
  }
});

test("GET /jobs/:id is 404 for an unknown job", async () => {
  const { base, close } = await harness(new GatedGenerator());
  try {
    assert.equal((await getJob(base, "nope")).status, 404);
  } finally {
    await close();
  }
});
