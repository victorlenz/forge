import type { NextFunction, Request, Response } from "express";
import { log, preview } from "../util/log";

/**
 * Logs each request on the way in and again as it completes: method, path, status, duration.
 * In verbose mode the request body prints on the way in and, for any error response (>=400),
 * the response body prints too — so a failed call shows exactly what came in and what went back.
 * Successful job polls (GET /jobs/:id → 2xx) are muted so the steady 2s device polling doesn't
 * drown out the meaningful lines.
 */
export function requestLogger() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = Date.now();
    const muted = isJobPoll(req);

    if (!muted) {
      log.info(`→ ${req.method} ${req.path}`);
      if (hasBody(req.body)) log.verbose(`  body: ${preview(req.body)}`);
    }

    const sent = captureBody(res);

    res.on("finish", () => {
      const errored = res.statusCode >= 400;
      if (muted && !errored) return; // successful poll — stay quiet
      log.info(`← ${req.method} ${req.path} → ${res.statusCode} (${Date.now() - start}ms)`);
      if (errored && sent.value !== undefined) log.verbose(`  response: ${preview(sent.value)}`);
    });

    next();
  };
}

/** Remember the payload passed to res.json/res.send so the logger can print it on error. */
function captureBody(res: Response): { value: unknown } {
  const sent: { value: unknown } = { value: undefined };
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    sent.value = body;
    return json(body);
  };
  return sent;
}

function hasBody(body: unknown): boolean {
  return body !== undefined && body !== null && !(typeof body === "object" && Object.keys(body).length === 0);
}

function isJobPoll(req: Request): boolean {
  return req.method === "GET" && req.path.startsWith("/jobs/");
}
