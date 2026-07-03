import { Router } from "express";
import type { SpecService } from "../../spec/SpecService";

/**
 * POST /spec — compile an approved spec-phase conversation into a schema-valid spec. The client
 * runs /chat until the user approves, then calls this to get the structured spec (which it can
 * capability-check) before sending it to /generate.
 */
export function specRoute(service: SpecService): Router {
  const router = Router();

  router.post("/spec", async (req, res) => {
    const messages = req.body?.messages;
    if (!Array.isArray(messages)) {
      res.status(400).json({ error: "body.messages must be an array" });
      return;
    }
    try {
      const outcome = await service.synthesize(messages);
      if (outcome.ok) {
        res.json({ ok: true, spec: outcome.spec, attempts: outcome.attempts });
      } else {
        res.status(422).json({ ok: false, errors: outcome.errors, attempts: outcome.attempts });
      }
    } catch (e) {
      res.status(502).json({ error: "spec synthesis failed", detail: (e as Error).message });
    }
  });

  return router;
}
