import type { Issue } from "../types";
import type { BindingAuth, EndpointBinding, EndpointRegistry } from "./EndpointRegistry";

/** A forge.http request as it arrives from the device. */
export interface ProxyRequest {
  method?: string;
  path?: string;
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  headers?: Record<string, string>;
}

/** The forge.http response shape returned to the device (mirrors HttpResponse in bridge.d.ts). */
export interface ProxyResponse {
  ok: boolean;
  status: number;
  body: unknown;
  errors: Issue[];
}

const DEFAULT_METHODS = ["GET"];

/**
 * Mediates forge.http calls: resolves a named binding, enforces the method allowlist and
 * rate limit, injects the credential server-side, forwards to the real host, and returns
 * parsed JSON. The device never learns the host or the key.
 */
export class ProxyService {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly registry: EndpointRegistry,
    private readonly secrets: (ref: string) => string | undefined,
  ) {}

  async forward(bindingName: string, request: ProxyRequest): Promise<ProxyResponse> {
    const binding = this.registry.resolve(bindingName);
    if (!binding) return reject(0, "unknown_binding", `no endpoint binding named "${bindingName}"`);

    const method = (request.method ?? "GET").toUpperCase();
    const allowed = binding.allowedMethods ?? DEFAULT_METHODS;
    if (!allowed.includes(method)) return reject(0, "method_not_allowed", `${method} not allowed for "${bindingName}"`);

    if (this.rateLimited(binding)) return reject(0, "rate_limited", `rate limit exceeded for "${bindingName}"`);

    let url: URL;
    try {
      url = this.buildUrl(binding, request);
    } catch (e) {
      return reject(0, "bad_path", (e as Error).message);
    }

    const init = this.buildInit(binding, method, request);
    return this.send(url, init);
  }

  /** Base URL + safe path + query; the app cannot override the host. */
  private buildUrl(binding: EndpointBinding, request: ProxyRequest): URL {
    const path = request.path ?? "";
    if (path.includes("://") || path.includes("..") || path.startsWith("//")) {
      throw new Error(`path may not change host or traverse: ${path}`);
    }
    const base = binding.baseUrl.endsWith("/") ? binding.baseUrl : binding.baseUrl + "/";
    const url = new URL(path.replace(/^\//, ""), base);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      url.searchParams.set(key, String(value));
    }
    const auth = binding.auth;
    if (auth?.type === "query") url.searchParams.set(auth.name ?? "key", this.secret(auth));
    return url;
  }

  private buildInit(binding: EndpointBinding, method: string, request: ProxyRequest): RequestInit {
    const headers: Record<string, string> = { ...sanitizeHeaders(request.headers) };
    const auth = binding.auth;
    if (auth?.type === "header") headers[auth.name ?? "Authorization"] = this.secret(auth);
    if (auth?.type === "bearer") headers["Authorization"] = `Bearer ${this.secret(auth)}`;

    const init: RequestInit = { method, headers };
    if (method !== "GET" && method !== "HEAD" && request.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(request.body);
    }
    return init;
  }

  private async send(url: URL, init: RequestInit): Promise<ProxyResponse> {
    try {
      const response = await fetch(url, init);
      const body = await parseBody(response);
      return { ok: response.ok, status: response.status, body, errors: response.ok ? [] : [{ code: "upstream_error", message: `upstream returned ${response.status}` }] };
    } catch (e) {
      return reject(0, "network_error", (e as Error).message);
    }
  }

  private secret(auth: BindingAuth): string {
    const value = this.secrets(auth.secretRef);
    if (!value) throw new Error(`missing secret: ${auth.secretRef}`);
    return value;
  }

  private rateLimited(binding: EndpointBinding): boolean {
    const limit = binding.rateLimitPerMinute;
    if (!limit) return false;
    const now = Date.now();
    const recent = (this.hits.get(binding.name) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= limit) return true;
    recent.push(now);
    this.hits.set(binding.name, recent);
    return false;
  }
}

function reject(status: number, code: string, message: string): ProxyResponse {
  return { ok: false, status, body: null, errors: [{ code, message }] };
}

/** Drop hop-by-hop and auth headers the app must not control; the binding owns credentials. */
function sanitizeHeaders(headers: Record<string, string> = {}): Record<string, string> {
  const blocked = new Set(["authorization", "host", "cookie", "content-length"]);
  return Object.fromEntries(Object.entries(headers).filter(([k]) => !blocked.has(k.toLowerCase())));
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null; // non-JSON upstreams are surfaced as null; forge.http is JSON-only
  }
}
