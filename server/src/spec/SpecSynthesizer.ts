import type { ChatMessage } from "../chat/ChatProvider";
import type { Issue } from "../types";

/**
 * Turns an approved spec-phase conversation into a candidate spec, as raw model text (expected to
 * be a JSON object). Swappable like ChatProvider/CodegenEngine — the validate-and-repair loop
 * lives in SpecService, not here, so this seam stays a thin LLM adapter.
 */
export interface SpecSynthesizer {
  readonly name: string;
  /** `priorErrors` carry the previous attempt's schema violations back to the model for repair. */
  synthesize(messages: ChatMessage[], priorErrors?: Issue[]): Promise<string>;
}
