import type { Issue, Manifest, ValidationResult } from "../../types";
import { fail, ok } from "../../types";
import type { SchemaSet } from "../SchemaSet";
import type { ValidationContext, Validator } from "../Validator";

/** The entry filename the manifest must declare for each type. */
const ENTRY_BY_TYPE = { A: "artifact.html", B: "config.json" } as const;

/**
 * Validates manifest.json against its schema, then checks it is consistent with the spec
 * and the host: type matches, the declared bridge version is supported, and the artifact
 * claims no capability the spec did not grant.
 */
export class ManifestValidator implements Validator {
  readonly name = "manifest";

  constructor(private readonly schemas: SchemaSet) {}

  async run({ spec, bundle, bridgeApiVersion }: ValidationContext): Promise<ValidationResult> {
    const raw = await bundle.read("manifest.json");
    if (raw === null) return ok; // StructureValidator reports the absence

    let manifest: Manifest;
    try {
      manifest = JSON.parse(raw) as Manifest;
    } catch {
      return fail({ code: "manifest_unparseable", message: "manifest.json is not valid JSON", path: "manifest.json" });
    }

    const schemaErrors = this.schemas.check("manifest", manifest);
    if (schemaErrors.length) return { ok: false, errors: schemaErrors };

    const errors = this.checkConsistency(manifest, spec, bridgeApiVersion);
    return errors.length ? { ok: false, errors } : ok;
  }

  private checkConsistency(manifest: Manifest, spec: ValidationContext["spec"], hostVersion: number): Issue[] {
    const errors: Issue[] = [];

    if (manifest.type !== spec.type) {
      errors.push({ code: "type_mismatch", message: `manifest type ${manifest.type} != spec type ${spec.type}` });
    }
    if (manifest.entry !== ENTRY_BY_TYPE[spec.type]) {
      errors.push({ code: "wrong_entry", message: `entry must be ${ENTRY_BY_TYPE[spec.type]} for type ${spec.type}` });
    }
    if (manifest.bridgeApiVersion > hostVersion) {
      errors.push({
        code: "bridge_version_unsupported",
        message: `artifact targets bridge v${manifest.bridgeApiVersion}; host implements v${hostVersion}`,
      });
    }
    this.reportExtras(errors, "outlet_not_granted", manifest.requiredOutlets, spec.requiredOutlets);
    this.reportExtras(errors, "endpoint_not_granted", manifest.requiredEndpoints, spec.requiredEndpoints);

    return errors;
  }

  /** Every capability the manifest claims must have been declared by the spec. */
  private reportExtras(errors: Issue[], code: string, claimed: string[] = [], granted: string[] = []): void {
    const grantedSet = new Set(granted);
    for (const name of claimed) {
      if (!grantedSet.has(name)) errors.push({ code, message: `manifest uses "${name}" but the spec did not declare it` });
    }
  }
}
