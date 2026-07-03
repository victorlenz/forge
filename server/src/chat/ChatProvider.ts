export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Relays the spec-phase conversation to an LLM. A seam, so the model/provider is swappable
 * and the rest of the server stays provider-blind. Implementations live behind this
 * interface; nothing above it may assume a particular vendor's API.
 */
export interface ChatProvider {
  readonly name: string;
  send(messages: ChatMessage[]): Promise<string>;
}
