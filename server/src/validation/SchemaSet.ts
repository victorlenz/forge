import fs from "node:fs";
import path from "node:path";
import Ajv2020 from "ajv/dist/2020";
import type { ValidateFunction } from "ajv";
import addFormats from "ajv-formats";
import type { Issue } from "../types";

/** Names of the JSON schemas shipped in contract/schemas. */
export type SchemaName = "spec" | "manifest" | "callblocker" | "endpoint-binding";

const SCHEMA_FILES: Record<SchemaName, string> = {
  spec: "spec.schema.json",
  manifest: "manifest.schema.json",
  callblocker: "callblocker.schema.json",
  "endpoint-binding": "endpoint-binding.schema.json",
};

/** Compiles the contract's JSON schemas once and validates payloads against them. */
export class SchemaSet {
  private readonly validators: Record<SchemaName, ValidateFunction>;

  private constructor(validators: Record<SchemaName, ValidateFunction>) {
    this.validators = validators;
  }

  static load(contractDir: string): SchemaSet {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(ajv);
    const schemasDir = path.join(contractDir, "schemas");

    const entries = Object.entries(SCHEMA_FILES) as [SchemaName, string][];
    const validators = Object.fromEntries(
      entries.map(([name, file]) => {
        const schema = JSON.parse(fs.readFileSync(path.join(schemasDir, file), "utf8"));
        return [name, ajv.compile(schema)];
      }),
    ) as Record<SchemaName, ValidateFunction>;

    return new SchemaSet(validators);
  }

  /** Returns [] when valid, otherwise one Issue per schema violation. */
  check(name: SchemaName, payload: unknown): Issue[] {
    const validate = this.validators[name];
    if (validate(payload)) return [];
    return (validate.errors ?? []).map((e) => ({
      code: "schema_violation",
      message: `${e.instancePath || "/"} ${e.message ?? "is invalid"}`,
      path: e.instancePath || undefined,
    }));
  }
}
