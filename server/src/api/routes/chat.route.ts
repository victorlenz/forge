import { Router } from "express";
import type { ChatProvider } from "../../chat/ChatProvider";

/** POST /chat — relay the spec-phase conversation to the configured LLM. */
export function chatRoute(provider: ChatProvider): Router {
  const router = Router();

  router.post("/chat", async (req, res) => {
    const messages = req.body?.messages;
    if (!Array.isArray(messages)) {
      res.status(400).json({ error: "body.messages must be an array" });
      return;
    }
    try {
      const reply = await provider.send(messages);
      res.json({ reply });
    } catch (e) {
      res.status(502).json({ error: "chat provider failed", detail: (e as Error).message });
    }
  });

  return router;
}
