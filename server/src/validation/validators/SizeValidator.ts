import { fail, ok, type ValidationResult } from "../../types";
import type { ValidationContext, Validator } from "../Validator";

/** Hard cap on a Type A artifact, matching AGENTS.md. */
export const MAX_ARTIFACT_BYTES = 256 * 1024;

/** Rejects Type A artifacts larger than the cap. Type B configs are covered by schema checks. */
export class SizeValidator implements Validator {
  readonly name = "size";

  async run({ spec, bundle }: ValidationContext): Promise<ValidationResult> {
    if (spec.type !== "A") return ok;

    const size = await bundle.byteSize("artifact.html");
    if (size === null) return ok; // StructureValidator already reports a missing entry file
    if (size <= MAX_ARTIFACT_BYTES) return ok;

    return fail({
      code: "artifact_too_large",
      message: `artifact.html is ${size} bytes; limit is ${MAX_ARTIFACT_BYTES}`,
      path: "artifact.html",
    });
  }
}
