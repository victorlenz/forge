/**
 * forge.* bridge API — the ONLY path from a Type A mini-app to native device state.
 *
 * Injected as a global `forge` object inside the sandboxed WebView. Every method is
 * async (bridge → native is message-passing). Generated code must reach native
 * capabilities only through this object; direct network, storage, or eval is forbidden
 * (see AGENTS.md).
 *
 * This file is the single source of truth for the API surface, consumed by:
 *   - the Flutter bridge implementation (must match these signatures),
 *   - the server validators (lint what the artifact is allowed to call),
 *   - the coding agent (writes artifacts against these signatures).
 *
 * Versioning: BRIDGE_API_VERSION is bumped on any breaking change. An artifact's
 * manifest declares the version it targets; the host refuses artifacts newer than it
 * implements.
 */

export const BRIDGE_API_VERSION = 1;

/** Any JSON-serializable value. The only data shape allowed across the bridge. */
export type Json =
  | null
  | boolean
  | number
  | string
  | Json[]
  | { [key: string]: Json };

/** A single problem with a rejected request. `path` locates it within the input. */
export interface ForgeIssue {
  code: string;      // stable machine code, e.g. "value_too_large"
  message: string;   // human-readable explanation
  path?: string;     // JSON path into the offending input, when applicable
}

/**
 * Result of any mutating call. Verdict-style by design: a rejected request reports
 * why via `errors` rather than throwing, so generated code can degrade gracefully.
 * `ok === true` guarantees the change was committed (or, in dryRun, would commit).
 */
export interface Verdict {
  ok: boolean;
  errors: ForgeIssue[];
}

/** Options accepted by any mutating call. */
export interface CommitOptions {
  /** Validate and simulate without committing. Default false. */
  dryRun?: boolean;
}

/**
 * Thrown (rather than returned as a Verdict) only for conditions the mini-app cannot
 * recover from: a requested capability is absent from this build, or an internal
 * bridge failure. Normal validation failures come back as `Verdict.errors`.
 */
export interface ForgeError extends Error {
  code: "capability_missing" | "internal";
  capability?: string; // set when code === "capability_missing"
}

export interface Forge {
  readonly apiVersion: number; // equals BRIDGE_API_VERSION of the host

  app: AppApi;
  storage: StorageApi;
  notifications: NotificationsApi;
  http: HttpApi;
}

/** Metadata + logging. Always present. */
export interface AppApi {
  /** Identity of the running mini-app. */
  info(): Promise<AppInfo>;
  /** Emit a diagnostic line to the host log. Never throws; not user-visible. */
  log(level: "debug" | "info" | "warn" | "error", message: string): void;
}

export interface AppInfo {
  id: string;         // stable per-app id; also the storage namespace
  name: string;
  apiVersion: number;
}

/**
 * Key-value persistence, scoped to this mini-app's namespace. Values are bounded in
 * size; writes are idempotent full overwrites (never partial merges).
 */
export interface StorageApi {
  get(key: string): Promise<Json | null>; // null when absent
  set(key: string, value: Json, options?: CommitOptions): Promise<Verdict>;
  remove(key: string, options?: CommitOptions): Promise<Verdict>;
  keys(): Promise<string[]>;
}

/**
 * Local notifications / reminders. An "alarm" is a scheduled notification — no code
 * runs at fire time; the OS only displays it. Scheduling far-future or many entries
 * is bounded; over-budget requests are rejected via Verdict.
 */
export interface NotificationsApi {
  schedule(spec: NotificationSpec, options?: CommitOptions): Promise<ScheduleVerdict>;
  cancel(id: string, options?: CommitOptions): Promise<Verdict>;
  list(): Promise<ScheduledNotification[]>;
}

export interface NotificationSpec {
  title: string;
  body?: string;
  at: string; // ISO 8601 datetime; must be in the future
}

/** A schedule() verdict also returns the new notification id when ok. */
export interface ScheduleVerdict extends Verdict {
  id?: string;
}

export interface ScheduledNotification {
  id: string;
  title: string;
  at: string; // ISO 8601
}

/**
 * External API access, mediated by the owner's server. The mini-app never makes a
 * direct network request (the WebView blocks it) and never sees a real host or API key.
 * It calls a NAMED BINDING; the server maps that binding to a real base URL, injects any
 * credential server-side, enforces its allowlist, and forwards the request.
 *
 * Only bindings the spec declared (spec.requiredEndpoints) AND the server has configured
 * are callable; anything else throws ForgeError "capability_missing". Because traffic
 * flows through the server, a networked mini-app requires the server to be reachable at
 * run time — apps with no bindings run fully offline.
 */
export interface HttpApi {
  call(binding: string, request?: HttpRequest): Promise<HttpResponse>;
}

export interface HttpRequest {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; // default GET
  path?: string;   // appended to the binding's server-side base URL; validated server-side
  query?: { [key: string]: string | number | boolean };
  body?: Json;     // JSON request body for write methods
  headers?: { [key: string]: string }; // safe subset; the server may drop or override
}

export interface HttpResponse {
  ok: boolean;            // true on a 2xx response
  status: number;         // HTTP status, or 0 for a transport/proxy failure
  body: Json | null;      // parsed JSON body; null when empty or non-JSON
  errors: ForgeIssue[];   // populated when ok is false (disallowed, rate-limited, network)
}

declare global {
  // eslint-disable-next-line no-var
  var forge: Forge;
}
