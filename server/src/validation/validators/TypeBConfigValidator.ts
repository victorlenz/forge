import { fail, ok, type ValidationResult } from "../../types";
import type { SchemaName, SchemaSet } from "../SchemaSet";
import type { ValidationContext, Validator } from "../Validator";

/** Maps a Type B outlet to the schema its config.json must satisfy. */
const CONFIG_SCHEMA_BY_OUTLET: Record<string, SchemaName> = {
  callBlocker: "callblocker",
};

/**
 * Validates a Type B artifact's config.json against the schema for its outlet. Enumeration
 * budget (e.g. call-directory entry limits) is a separate, platform-specific check applied
 * when the config is compiled per platform — not here.
 */
export class TypeBConfigValidator implements Validator {
  readonly name = "typeb-config";

  constructor(private readonly schemas: SchemaSet) {}

  async run({ spec, bundle }: ValidationContext): Promise<ValidationResult> {
    if (spec.type !== "B") return ok;

    const outlet = spec.requiredOutlets.find((name) => name in CONFIG_SCHEMA_BY_OUTLET);
    if (!outlet) {
      return fail({ code: "unknown_typeb_outlet", message: `no config schema for outlets: ${spec.requiredOutlets.join(", ")}` });
    }

    const raw = await bundle.read("config.json");
    if (raw === null) return ok; // StructureValidator reports the absence

    let config: unknown;
    try {
      config = JSON.parse(raw);
    } catch {
      return fail({ code: "config_unparseable", message: "config.json is not valid JSON", path: "config.json" });
    }

    const errors = this.schemas.check(CONFIG_SCHEMA_BY_OUTLET[outlet]!, config);
    return errors.length ? { ok: false, errors } : ok;
  }
}
