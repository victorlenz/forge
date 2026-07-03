import type { ChatMessage } from "../chat/ChatProvider";
import { renderConversation, runCliCompletion } from "../chat/cliCompletion";
import type { CliConfig } from "../config";
import type { Issue } from "../types";
import type { SpecSynthesizer } from "./SpecSynthesizer";

/**
 * Instructs the model to compile the conversation into the spec JSON. Describes the target shape
 * (contract/schemas/spec.schema.json) in plain language; provider-neutral, like the chat persona.
 */
const SPEC_SYNTHESIS_SYSTEM = [
  "You compile an approved Forge mini-app conversation into its machine-readable spec.",
  "Read the conversation and output ONE JSON object and nothing else — no prose, no markdown fences.",
  "The object is the spec for the app the user approved. Use exactly these fields, and no others:",
  '  specVersion: 1',
  '  id: lowercase slug matching ^[a-z0-9][a-z0-9-]{0,63}$, derived from the app name',
  '  name: the human title, 1 to 60 characters',
  '  type: "A" for a self-contained web mini-app, or "B" for a native-driven config (only the call blocker today)',
  '  summary: 1 to 2000 characters, describing precisely what to build — enough for a coding agent',
  '  requiredOutlets: a subset of ["storage","notifications","callBlocker"], only what the app truly needs',
  '  requiredEndpoints: OPTIONAL array of external-API binding slugs (^[a-z0-9][a-z0-9-]{0,63}$); omit for offline apps',
  '  acceptance: OPTIONAL array of short, testable statements that will guide the smoke tests',
  '  typeBConfig: REQUIRED only when type is "B" — the outlet intent. For callBlocker:',
  '    { "configVersion": 1, "rules": [ { "pattern": "+digits, X = one wildcard digit", "label": "optional note" } ] }',
  "Choose the minimal requiredOutlets: a tracker needs [\"storage\"]; a reminder needs [\"notifications\"];",
  "a call blocker is type \"B\" with [\"callBlocker\"]. Output valid JSON only.",
  "If the conversation does not describe a buildable app (too vague, nothing approved, or empty),",
  'do NOT refuse in prose — output exactly { "unbuildable": "<one sentence telling the user what to do>" }.',
].join("\n");

export class ClaudeCliSpecSynthesizer implements SpecSynthesizer {
  readonly name = "claude-cli-spec";

  constructor(private readonly config: CliConfig) {}

  async synthesize(messages: ChatMessage[], priorErrors?: Issue[]): Promise<string> {
    return runCliCompletion(this.config, SPEC_SYNTHESIS_SYSTEM, buildPrompt(messages, priorErrors), "spec");
  }
}

/** The conversation, plus a repair instruction listing the prior attempt's schema errors. */
function buildPrompt(messages: ChatMessage[], priorErrors?: Issue[]): string {
  let prompt = renderConversation(messages);
  if (priorErrors?.length) {
    prompt +=
      "\n\nUser: The previous spec JSON was invalid. Fix exactly these problems and output only corrected JSON:\n" +
      priorErrors.map((error) => `- [${error.code}] ${error.message}${error.path ? ` (at ${error.path})` : ""}`).join("\n");
  }
  return `${prompt}\n\nAssistant:`;
}
