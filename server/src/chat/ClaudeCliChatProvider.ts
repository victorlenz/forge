import type { CliConfig } from "../config";
import { renderTranscript, runCliCompletion } from "./cliCompletion";
import type { ChatMessage, ChatProvider } from "./ChatProvider";

/**
 * The spec-phase persona. Kept here (not in env) because it is behavior, not configuration.
 * Provider-neutral: it shapes the conversation, not any vendor's API.
 */
const SPEC_PHASE_SYSTEM = [
  "You are Forge's spec assistant. The user describes a small personal mini-app they want.",
  "Ask concise clarifying questions about behavior and any security-relevant choices, then,",
  "once the requirement is clear, propose a short plain-language summary they can approve.",
  "Mini-apps are either a self-contained web app (Type A) or a native-driven config (Type B).",
  "They reach the device only through fixed capabilities (storage, notifications, call blocking)",
  "and external APIs only through a server proxy. Do not promise anything outside these.",
  "You cannot build or hand anything off yourself: the build only starts when the user taps the",
  "\"Create app\" button below the chat. Once they approve the summary, tell them to tap it — never",
  "claim the app is being built, handed off to Forge, or that nothing more is needed from them.",
  "Keep replies short and conversational. Do not write code.",
].join(" ");

/**
 * Chat provider backed by the Claude Code CLI in print mode with all tools disabled — a pure
 * conversation, no file or shell access. The full transcript is re-sent on stdin each turn
 * (the provider is stateless); the CLI's structured JSON output is parsed for the reply text.
 */
export class ClaudeCliChatProvider implements ChatProvider {
  readonly name = "claude-cli";

  constructor(private readonly config: CliConfig) {}

  async send(messages: ChatMessage[]): Promise<string> {
    return runCliCompletion(this.config, SPEC_PHASE_SYSTEM, renderTranscript(messages), "chat");
  }
}
