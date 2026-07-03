import { Router } from "express";
import type { ProxyService } from "../../proxy/ProxyService";

/**
 * POST /proxy — the forge.http mediator. Body: { binding, request }. The device's bridge
 * calls this; the response mirrors HttpResponse in bridge.d.ts. Application-level failures
 * (unknown binding, method blocked, rate limited) come back as HTTP 200 with ok:false so the
 * mini-app handles them through its normal Verdict path.
 */
export function proxyRoute(service: ProxyService): Router {
  const router = Router();

  router.post("/proxy", async (req, res) => {
    const binding = req.body?.binding;
    if (typeof binding !== "string") {
      res.status(400).json({ error: "body.binding must be a string" });
      return;
    }
    const result = await service.forward(binding, req.body?.request ?? {});
    res.json(result);
  });

  return router;
}
