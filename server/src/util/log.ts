/**
 * Central logger. Verbose mode (on by default; set FORGE_QUIET=1 to mute the chatty lines) prints
 * every CLI subprocess invocation with its input/output and every request/response body, so the
 * operator can see exactly what the server is doing and why anything failed. Errors always print,
 * with their stack, regardless of verbosity.
 */
const VERBOSE = process.env.FORGE_QUIET !== "1";

export const log = {
  isVerbose: VERBOSE,
  /** Always printed: significant lifecycle events (requests, jobs, stages). */
  info(message: string): void {
    console.log(message);
  },
  /** Only in verbose mode: high-volume detail (CLI I/O, request/response bodies). */
  verbose(message: string): void {
    if (VERBOSE) console.log(message);
  },
  /** Always printed, to stderr, with a stack when an Error is given. */
  error(message: string, err?: unknown): void {
    if (err instanceof Error) console.error(`${message}\n${err.stack ?? err.message}`);
    else if (err !== undefined) console.error(message, err);
    else console.error(message);
  },
};

/** One-line, length-capped, newline-collapsed preview of a value for logging. */
export function preview(value: unknown, max = 800): string {
  const text = typeof value === "string" ? value : safeStringify(value);
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length > max ? `${collapsed.slice(0, max)}… (+${collapsed.length - max} chars)` : collapsed;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
