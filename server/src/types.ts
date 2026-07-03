/** Shared domain types. Mirrors the contract schemas; the schemas remain authoritative. */

/** One problem with a rejected request or artifact. `path` locates it within the input. */
export interface Issue {
  code: string;
  message: string;
  path?: string;
}

/** Outcome of a validation step. */
export interface ValidationResult {
  ok: boolean;
  errors: Issue[];
}

export const ok: ValidationResult = { ok: true, errors: [] };

export function fail(...errors: Issue[]): ValidationResult {
  return { ok: false, errors };
}

/** The artifact type a spec asks for. */
export type ArtifactType = "A" | "B";

/** Machine-readable mini-app spec (see contract/schemas/spec.schema.json). */
export interface Spec {
  specVersion: number;
  id: string;
  name: string;
  type: ArtifactType;
  summary: string;
  requiredOutlets: string[];
  requiredEndpoints?: string[];
  acceptance?: string[];
  typeBConfig?: Record<string, unknown>;
}

/** Artifact manifest (see contract/schemas/manifest.schema.json). */
export interface Manifest {
  name: string;
  icon: string;
  type: ArtifactType;
  bridgeApiVersion: number;
  requiredOutlets: string[];
  requiredEndpoints?: string[];
  entry: string;
  version: string;
}
