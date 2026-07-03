import type { GenerationStage, SealedBundle } from "../orchestrator/GenerateOrchestrator";
import type { Issue } from "../types";

/** Lifecycle of a generation job. Terminal states are `succeeded` and `failed`. */
export type JobStatus = "running" | "succeeded" | "failed";

/**
 * A generation job's full state. Persisted as one JSON file so it survives a server restart:
 * a device can reconnect after the app (or the server) was closed and keep polling.
 */
export interface Job {
  id: string;
  /** The spec id — the gallery installs the finished bundle under this. */
  specId: string;
  /** App name, so the device can label the "cooking" tile before the bundle exists. */
  name: string;
  status: JobStatus;
  stage: GenerationStage;
  /** 1-based codegen attempt in progress (0 while queued). */
  attempt: number;
  /** Present once `succeeded`: the artifact the device installs. */
  bundle?: SealedBundle;
  /** Present once `failed`: why generation could not complete. */
  errors?: Issue[];
  failedAt?: string;
  createdAt: number;
  updatedAt: number;
}

/** The device-facing view of a job. Mirrors the app's JobStatus. */
export function serializeJob(job: Job): Record<string, unknown> {
  return {
    id: job.id,
    specId: job.specId,
    name: job.name,
    status: job.status,
    stage: job.stage,
    attempt: job.attempt,
    ...(job.bundle ? { bundle: job.bundle } : {}),
    ...(job.errors ? { errors: job.errors } : {}),
    ...(job.failedAt ? { failedAt: job.failedAt } : {}),
  };
}
