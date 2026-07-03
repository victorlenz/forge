import type { CliConfig } from "../config";
import { runProcess } from "../util/runProcess";
import type { ChatMessage } from "./ChatProvider";

/**
 * Shared plumbing for the CLI-backed LLM uses (spec-phase chat and spec synthesis): render a
 * transcript, run one print-mode completion with a system prompt, and pull the reply out of the
 * CLI's JSON. Kept provider-neutral — it shapes input/output, not any vendor's API.
 */

/** Flatten the conversation (system turns dropped) into the CLI's single-prompt form. */
export function renderConversation(messages: ChatMessage[]): string {
  return messages
    .filter((message) => message.role !== "system")
    .map((message) => `${message.role === "user" ? "User" : "Assistant"}: ${message.content}`)
    .join("\n");
}

/** A conversation ready for the model to continue, ending on the assistant's turn. */
export function renderTranscript(messages: ChatMessage[]): string {
  return `${renderConversation(messages)}\n\nAssistant:`;
}

/**
 * Pull the assistant text out of `--output-format json`. The CLI can exit 0 yet still report a
 * failure (rate limit, overload, refusal) via `is_error`, putting a human error message in
 * `result`; treat that as an error so it surfaces as the real reason instead of being mistaken
 * downstream for a malformed reply. Falls back to the raw output when it isn't the CLI wrapper.
 */
export function extractReply(raw: string): string {
  let parsed: { result?: unknown; is_error?: unknown; subtype?: unknown; api_error_status?: unknown };
  try {
    parsed = JSON.parse(raw);
  } catch {
    return raw.trim(); // not the CLI's JSON envelope — use as-is
  }
  if (parsed.is_error === true) {
    const detail = typeof parsed.result === "string" && parsed.result.trim()
      ? parsed.result.trim()
      : `CLI reported an error (subtype: ${String(parsed.subtype ?? "unknown")})`;
    const status = parsed.api_error_status ? ` [status ${String(parsed.api_error_status)}]` : "";
    throw new Error(`LLM CLI error${status}: ${detail}`);
  }
  if (typeof parsed.result === "string") return parsed.result;
  return raw.trim();
}

/** Run one completion: append the system prompt, feed the transcript on stdin, return the reply. */
export async function runCliCompletion(
  config: CliConfig,
  systemPrompt: string,
  transcript: string,
  label = "cli",
): Promise<string> {
  const args = [...config.args, "--append-system-prompt", systemPrompt];
  const raw = await runProcess(config.command, args, { timeoutMs: config.timeoutMs, input: transcript, label });
  return extractReply(raw);
}
