import { Router } from "express";
import type { GenerationJobService } from "../../jobs/GenerationJobService";
import { serializeJob } from "../../jobs/Job";

/**
 * GET /jobs/:id — the current state of a generation job: its stage while running, the sealed
 * bundle once succeeded, or the errors once failed. A 404 means the job is unknown or expired,
 * which the device reads as an interrupted build.
 */
export function jobsRoute(jobs: GenerationJobService): Router {
  const router = Router();

  router.get("/jobs/:id", (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: "unknown job" });
      return;
    }
    res.json(serializeJob(job));
  });

  return router;
}
