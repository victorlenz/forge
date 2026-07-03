import fs from "node:fs";
import type { SchemaSet } from "../validation/SchemaSet";

/** How a credential is attached to the outbound request. */
export interface BindingAuth {
  type: "header" | "query" | "bearer";
  name?: string;
  secretRef: string;
}

/** One server-configured forge.http endpoint (see contract/schemas/endpoint-binding.schema.json). */
export interface EndpointBinding {
  name: string;
  baseUrl: string;
  allowedMethods?: string[];
  auth?: BindingAuth;
  rateLimitPerMinute?: number;
}

/**
 * The set of endpoint bindings the owner configured. Loaded from a JSON file and validated
 * against the contract schema at startup, so a malformed binding fails loudly rather than at
 * request time. Mini-apps resolve bindings by name only; the real hosts and keys live here.
 */
export class EndpointRegistry {
  private readonly byName: Map<string, EndpointBinding>;

  private constructor(bindings: EndpointBinding[]) {
    this.byName = new Map(bindings.map((b) => [b.name, b]));
  }

  static load(file: string, schemas: SchemaSet): EndpointRegistry {
    const bindings = EndpointRegistry.readFile(file);
    for (const binding of bindings) {
      const errors = schemas.check("endpoint-binding", binding);
      if (errors.length) {
        throw new Error(`invalid endpoint binding "${binding?.name ?? "?"}": ${errors.map((e) => e.message).join("; ")}`);
      }
    }
    return new EndpointRegistry(bindings);
  }

  resolve(name: string): EndpointBinding | undefined {
    return this.byName.get(name);
  }

  private static readFile(file: string): EndpointBinding[] {
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(parsed)) throw new Error(`${file} must contain a JSON array of endpoint bindings`);
    return parsed as EndpointBinding[];
  }
}
