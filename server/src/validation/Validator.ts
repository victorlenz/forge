import type { Spec, ValidationResult } from "../types";
import type { ArtifactBundle } from "../workspace/ArtifactBundle";

/** Everything a validator may inspect about one generation attempt. */
export interface ValidationContext {
  spec: Spec;
  bundle: ArtifactBundle;
  bridgeApiVersion: number;
}

/**
 * One deterministic check on a generated artifact. Validators are pluggable and ordered;
 * the pipeline runs them cheapest-first and stops at the first failure. A validator never
 * calls the model — it judges the model's output.
 */
export interface Validator {
  readonly name: string;
  run(ctx: ValidationContext): Promise<ValidationResult>;
}
