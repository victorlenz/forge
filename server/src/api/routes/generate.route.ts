import { Router } from "express";
import type { GenerationJobService } from "../../jobs/GenerationJobService";
import type { Spec } from "../../types";
import type { SchemaSet } from "../../validation/SchemaSet";

/**
 * POST /generate — validate the incoming spec, then enqueue a background generation job.
 * Returns 202 with the job id immediately; the device polls GET /jobs/:id for progress and
 * the finished bundle, so generation continues even if the app is closed.
 */
export function generateRoute(jobs: GenerationJobService, schemas: SchemaSet): Router {
  const router = Router();

  router.post("/generate", async (req, res) => {
    const spec = req.body?.spec;
    const specErrors = schemas.check("spec", spec);
    if (specErrors.length) {
      res.status(400).json({ error: "invalid spec", errors: specErrors });
      return;
    }

    try {
      const job = await jobs.enqueue(spec as Spec);
      res.status(202).json({ jobId: job.id });
    } catch (e) {
      res.status(500).json({ error: "could not start generation", detail: (e as Error).message });
    }
  });

  return router;
}
