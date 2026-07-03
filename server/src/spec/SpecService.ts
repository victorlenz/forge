import type { ChatMessage } from "../chat/ChatProvider";
import type { Issue, Spec } from "../types";
import type { SchemaSet } from "../validation/SchemaSet";
import type { SpecSynthesizer } from "./SpecSynthesizer";

export type SpecOutcome =
  | { ok: true; spec: Spec; attempts: number }
  | { ok: false; errors: Issue[]; attempts: number };

/**
 * Synthesizes a schema-valid spec from an approved conversation: ask the synthesizer, parse the
 * JSON, validate against the contract's spec schema, and repair on failure — bounded, exactly
 * like GenerateOrchestrator's loop but for the spec instead of the artifact. The schema, not the
 * model, decides success.
 */
export class SpecService {
  constructor(
    private readonly synthesizer: SpecSynthesizer,
    private readonly schemas: SchemaSet,
    private readonly maxRepairAttempts: number,
    private readonly log: (message: string) => void = () => {},
  ) {}

  async synthesize(messages: ChatMessage[]): Promise<SpecOutcome> {
    let priorErrors: Issue[] | undefined;

    for (let attempt = 1; attempt <= this.maxRepairAttempts + 1; attempt++) {
      const raw = await this.synthesizer.synthesize(messages, priorErrors);
      const parsed = extractJsonObject(raw);
      const refusal = unbuildableReason(parsed);
      if (refusal !== null) {
        // The model deliberately declined; repairing can't help, so surface the reason at once.
        this.log(`[spec] attempt ${attempt} unbuildable: ${refusal}`);
        return { ok: false, errors: [{ code: "spec_unbuildable", message: refusal }], attempts: attempt };
      }
      const errors = parsed === null
        ? [{ code: "spec_not_json", message: "output was not a single JSON object" }]
        : this.schemas.check("spec", parsed);

      if (errors.length === 0) return { ok: true, spec: parsed as unknown as Spec, attempts: attempt };
      // Make the failure diagnosable: the raw model output is otherwise invisible to the operator.
      this.log(
        `[spec] attempt ${attempt} rejected (${errors.map((e) => e.code).join(", ")}); ` +
          `raw output: ${JSON.stringify(raw.slice(0, 500))}`,
      );
      priorErrors = errors;
      if (attempt === this.maxRepairAttempts + 1) return { ok: false, errors, attempts: attempt };
    }

    // Unreachable: the loop always returns. Kept for exhaustiveness.
    return { ok: false, errors: [{ code: "internal", message: "spec loop exited unexpectedly" }], attempts: 0 };
  }
}

/** The reason string when the model declined via the `{ "unbuildable": "..." }` escape hatch. */
function unbuildableReason(parsed: Record<string, unknown> | null): string | null {
  return parsed !== null && typeof parsed["unbuildable"] === "string" ? parsed["unbuildable"] : null;
}

/**
 * Extract one JSON object from model text, tolerant of the ways the model wraps it: the whole
 * string, a ```json fence, the outermost braces, or — when prose contains an incidental brace
 * before the real object — the first brace-balanced object found by scanning.
 */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  const candidates = [trimmed, unfence(trimmed), betweenBraces(trimmed), ...balancedObjects(trimmed)];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const value = JSON.parse(candidate);
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        return value as Record<string, unknown>;
      }
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function unfence(text: string): string | null {
  const match = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match ? match[1]!.trim() : null;
}

function betweenBraces(text: string): string | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return start >= 0 && end > start ? text.slice(start, end + 1) : null;
}

/**
 * Every brace-balanced `{...}` run at top level, in order, ignoring braces inside JSON string
 * literals. Lets the caller try each when prose wraps the real object in incidental braces
 * (e.g. "Here's the spec {note}: {realObject}").
 */
function balancedObjects(text: string): string[] {
  const objects: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}" && depth > 0 && --depth === 0) {
      objects.push(text.slice(start, i + 1));
    }
  }
  return objects;
}
