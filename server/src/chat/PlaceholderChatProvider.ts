import type { ChatMessage, ChatProvider } from "./ChatProvider";

/**
 * Stand-in until a real provider is wired up. Keeps /chat responding so the app's chat flow
 * can be built end-to-end. Replace with an implementation that calls the configured LLM
 * (via the coding CLI or a provider HTTP API) — see [[provider-agnostic-llm]].
 */
export class PlaceholderChatProvider implements ChatProvider {
  readonly name = "placeholder";

  async send(messages: ChatMessage[]): Promise<string> {
    const last = messages.at(-1)?.content ?? "";
    return `chat provider not configured yet. You said: ${last}`;
  }
}
