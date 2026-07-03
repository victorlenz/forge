import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const HEADER = "x-forge-device-secret";

/**
 * Gate every request on the per-device shared secret. Constant-time comparison so the
 * endpoint can't be probed by timing. This is the only auth in v1 (single owner, single
 * device); it is not a multi-user system.
 */
export function deviceAuth(expectedSecret: string) {
  const expected = Buffer.from(expectedSecret);

  return (req: Request, res: Response, next: NextFunction): void => {
    const provided = Buffer.from(String(req.header(HEADER) ?? ""));
    if (provided.length === expected.length && crypto.timingSafeEqual(provided, expected)) {
      next();
      return;
    }
    res.status(401).json({ error: "unauthorized" });
  };
}
