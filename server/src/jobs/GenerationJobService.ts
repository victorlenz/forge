import type { Generator, StageUpdate } from "../orchestrator/GenerateOrchestrator";
import type { Spec } from "../types";
import type { Job } from "./Job";
import type { JobStore } from "./JobStore";

/** Where the service reports lifecycle progress. Defaults to the console; silenced in tests. */
export type JobLogger = (message: string) => void;

/**
 * Runs generation as a background job: the request returns as soon as the job is recorded, and
 * the device polls for progress. The orchestrator does the work; this service owns the job's
 * lifecycle, translating stage callbacks and the final outcome into persisted job state, and
 * logging each transition so the operator can watch a build proceed.
 */
export class GenerationJobService {
  constructor(
    private readonly store: JobStore,
    private readonly orchestrator: Generator,
    private readonly log: JobLogger = () => {},
  ) {}

  /** Record a job and start generating without blocking the caller. */
  async enqueue(spec: Spec): Promise<Job> {
    const job = await this.store.create(spec.id, spec.name);
    this.log(`[job ${short(job.id)}] queued "${spec.name}" (${spec.id})`);
    void this.run(job.id, spec);
    return job;
  }

  get(id: string): Job | undefined {
    return this.store.get(id);
  }

  private async run(id: string, spec: Spec): Promise<void> {
    try {
      const outcome = await this.orchestrator.generate(spec, (update) => this.recordStage(id, update));
      if (outcome.ok) {
        await this.store.update(id, { status: "succeeded", stage: "finishing", bundle: outcome.bundle });
        this.log(`[job ${short(id)}] ✓ succeeded (${outcome.attempts} attempt(s))`);
      } else {
        await this.store.update(id, { status: "failed", errors: outcome.errors, failedAt: outcome.failedAt });
        this.log(`[job ${short(id)}] ✗ failed at ${outcome.failedAt ?? "?"}: ${summarize(outcome.errors)}`);
      }
    } catch (e) {
      await this.store.update(id, {
        status: "failed",
        errors: [{ code: "internal", message: (e as Error).message }],
      });
      this.log(`[job ${short(id)}] ✗ crashed: ${(e as Error).message}`);
    }
  }

  /** Persist and log a stage transition. Fire-and-forget: stage updates arrive sequentially, and
   *  a lost intermediate stage is harmless — the terminal state is written durably in `run`. */
  private recordStage(id: string, update: StageUpdate): void {
    this.log(`[job ${short(id)}] ${update.stage}${update.attempt ? ` (attempt ${update.attempt})` : ""}`);
    void this.store.update(id, { stage: update.stage, attempt: update.attempt }).catch(() => {});
  }
}

function short(id: string): string {
  return id.slice(0, 8);
}

function summarize(errors: { message: string }[]): string {
  return errors.map((e) => e.message).join("; ") || "no detail";
}
