import type { CodegenEngine } from "../codegen/CodegenEngine";
import type { Issue, Manifest, Spec } from "../types";
import type { ValidatorPipeline } from "../validation/ValidatorPipeline";
import type { WorkspaceManager } from "../workspace/WorkspaceManager";

/** The artifact shipped to the device when generation succeeds. */
export interface SealedBundle {
  manifest: Manifest;
  /** Filename → contents. The entry file plus its manifest; smoke tests stay server-side. */
  files: Record<string, string>;
}

export type GenerateOutcome =
  | { ok: true; bundle: SealedBundle; attempts: number }
  | { ok: false; errors: Issue[]; failedAt?: string; attempts: number };

/**
 * A coarse, user-facing phase of generation. Codegen itself is an opaque LLM call, so these
 * mark the orchestrator's boundaries — the finest progress we can report honestly.
 */
export type GenerationStage = "queued" | "generating" | "checking" | "repairing" | "finishing";

export interface StageUpdate {
  stage: GenerationStage;
  /** 1-based codegen attempt this update belongs to (0 while queued). */
  attempt: number;
}

/** Notified as a job moves between stages, so a caller can persist progress for the UI. */
export type StageListener = (update: StageUpdate) => void;

const IGNORE_STAGES: StageListener = () => {};

/** The generation capability the job service depends on, so it can be faked in tests. */
export interface Generator {
  generate(spec: Spec, onStage?: StageListener): Promise<GenerateOutcome>;
}

export interface OrchestratorDeps {
  workspaces: WorkspaceManager;
  engine: CodegenEngine;
  pipeline: ValidatorPipeline;
  bridgeApiVersion: number;
  maxRepairAttempts: number;
}

/**
 * The generation workflow: generate → validate → repair, bounded. The orchestrator owns
 * the loop; the model owns nothing but step one, and validators — not the model — decide
 * success. Every job runs in a fresh workspace that is always cleaned up.
 */
export class GenerateOrchestrator {
  constructor(private readonly deps: OrchestratorDeps) {}

  async generate(spec: Spec, onStage: StageListener = IGNORE_STAGES): Promise<GenerateOutcome> {
    onStage({ stage: "queued", attempt: 0 });
    const workspace = await this.deps.workspaces.create(spec);
    try {
      return await this.runAttempts(spec, workspace.dir, workspace.bundle, onStage);
    } finally {
      await workspace.cleanup();
    }
  }

  private async runAttempts(
    spec: Spec,
    dir: string,
    bundle: Awaited<ReturnType<WorkspaceManager["create"]>>["bundle"],
    onStage: StageListener,
  ): Promise<GenerateOutcome> {
    let priorErrors: Issue[] | undefined;

    for (let attempt = 1; attempt <= this.deps.maxRepairAttempts + 1; attempt++) {
      onStage({ stage: attempt === 1 ? "generating" : "repairing", attempt });
      await this.deps.engine.generate(dir, spec, priorErrors);

      onStage({ stage: "checking", attempt });
      const result = await this.deps.pipeline.run({ spec, bundle, bridgeApiVersion: this.deps.bridgeApiVersion });
      if (result.ok) {
        onStage({ stage: "finishing", attempt });
        return { ok: true, bundle: await this.seal(spec, bundle), attempts: attempt };
      }
      priorErrors = result.errors;
      if (attempt === this.deps.maxRepairAttempts + 1) {
        return { ok: false, errors: result.errors, failedAt: result.failedAt, attempts: attempt };
      }
    }

    // Unreachable: the loop always returns. Kept for exhaustiveness.
    return { ok: false, errors: [{ code: "internal", message: "generation loop exited unexpectedly" }], attempts: 0 };
  }

  /** Collect the entry file and manifest into the payload the device installs. */
  private async seal(
    spec: Spec,
    bundle: Awaited<ReturnType<WorkspaceManager["create"]>>["bundle"],
  ): Promise<SealedBundle> {
    const entryName = spec.type === "A" ? "artifact.html" : "config.json";
    const manifestRaw = (await bundle.read("manifest.json"))!;
    const entryRaw = (await bundle.read(entryName))!;

    return {
      manifest: JSON.parse(manifestRaw) as Manifest,
      files: { "manifest.json": manifestRaw, [entryName]: entryRaw },
    };
  }
}
