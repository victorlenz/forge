import type { Issue } from "../types";
import type { ValidationContext, Validator } from "./Validator";

export interface PipelineResult {
  ok: boolean;
  /** Name of the validator that failed, when ok is false. */
  failedAt?: string;
  errors: Issue[];
}

/**
 * Runs an ordered list of validators, fail-fast. Order cheap → expensive so a cheap
 * structural failure never pays for a headless browser run. The list is injected, so
 * validators can be added, removed, or reordered without touching this class.
 */
export class ValidatorPipeline {
  constructor(private readonly validators: Validator[]) {}

  async run(ctx: ValidationContext): Promise<PipelineResult> {
    for (const validator of this.validators) {
      const result = await validator.run(ctx);
      if (!result.ok) {
        return { ok: false, failedAt: validator.name, errors: result.errors };
      }
    }
    return { ok: true, errors: [] };
  }
}
