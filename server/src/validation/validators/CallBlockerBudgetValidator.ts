import { fail, ok, type ValidationResult } from "../../types";
import { overBudgetIssue, type CallBlockerConfig } from "../../typeb/callBlocker";
import type { ValidationContext, Validator } from "../Validator";

const CALL_BLOCKER_OUTLET = "callBlocker";

/**
 * Rejects a call-blocker config whose patterns enumerate to more numbers than the platform
 * budget allows. This is the platform-specific check that TypeBConfigValidator defers to; it runs
 * after it, so config.json is already schema-valid (rules present, patterns well-formed).
 */
export class CallBlockerBudgetValidator implements Validator {
  readonly name = "callblocker-budget";

  async run({ spec, bundle }: ValidationContext): Promise<ValidationResult> {
    if (spec.type !== "B" || !spec.requiredOutlets.includes(CALL_BLOCKER_OUTLET)) return ok;

    const raw = await bundle.read("config.json");
    if (raw === null) return ok; // StructureValidator reports the absence

    let config: CallBlockerConfig;
    try {
      config = JSON.parse(raw) as CallBlockerConfig;
    } catch {
      return ok; // TypeBConfigValidator reports the parse failure
    }
    if (!Array.isArray(config.rules)) return ok; // TypeBConfigValidator reports the shape

    const issue = overBudgetIssue(config);
    return issue ? fail(issue) : ok;
  }
}
