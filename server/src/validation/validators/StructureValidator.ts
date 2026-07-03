import { fail, ok, type ValidationResult } from "../../types";
import type { ValidationContext, Validator } from "../Validator";

/** The expected entry file for each artifact type. */
const ENTRY_BY_TYPE = { A: "artifact.html", B: "config.json" } as const;

/** Confirms the required files exist before any deeper check runs. */
export class StructureValidator implements Validator {
  readonly name = "structure";

  async run({ spec, bundle }: ValidationContext): Promise<ValidationResult> {
    const missing: string[] = [];
    if (!(await bundle.has("manifest.json"))) missing.push("manifest.json");

    const entry = ENTRY_BY_TYPE[spec.type];
    if (!(await bundle.has(entry))) missing.push(entry);

    if (missing.length === 0) return ok;
    return fail(
      ...missing.map((file) => ({ code: "missing_file", message: `required file not produced: ${file}` })),
    );
  }
}
