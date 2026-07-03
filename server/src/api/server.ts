import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { log } from "../util/log";
import type { ChatProvider } from "../chat/ChatProvider";
import type { GenerationJobService } from "../jobs/GenerationJobService";
import type { ProxyService } from "../proxy/ProxyService";
import type { SpecService } from "../spec/SpecService";
import type { SchemaSet } from "../validation/SchemaSet";
import { deviceAuth } from "./auth";
import { requestLogger } from "./requestLogger";
import { chatRoute } from "./routes/chat.route";
import { generateRoute } from "./routes/generate.route";
import { jobsRoute } from "./routes/jobs.route";
import { proxyRoute } from "./routes/proxy.route";
import { specRoute } from "./routes/spec.route";

export interface ApiDeps {
  deviceSecret: string;
  chatProvider: ChatProvider;
  specService: SpecService;
  jobs: GenerationJobService;
  proxyService: ProxyService;
  schemas: SchemaSet;
}

/** Builds the Express app: health check open, everything else behind device auth. */
export function buildApp(deps: ApiDeps): Express {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use(requestLogger());

  app.get("/health", (_req, res) => res.json({ ok: true }));

  app.use(deviceAuth(deps.deviceSecret));
  app.use(chatRoute(deps.chatProvider));
  app.use(specRoute(deps.specService));
  app.use(generateRoute(deps.jobs, deps.schemas));
  app.use(jobsRoute(deps.jobs));
  app.use(proxyRoute(deps.proxyService));

  // Last line of defence: anything thrown in a handler (or a malformed JSON body) lands here,
  // gets logged with its stack, and returns a clean 4xx/5xx instead of a silent hang.
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
    const status = err.status ?? (err.type === "entity.parse.failed" ? 400 : 500);
    log.error(`✗ ${req.method} ${req.path} threw (${status})`, err);
    if (!res.headersSent) res.status(status).json({ error: err.message });
  });

  return app;
}
