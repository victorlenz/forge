import path from "node:path";

/** Immutable, validated runtime configuration, built once from the environment. */
export interface Config {
  port: number;
  deviceSecret: string;
  contractDir: string;
  workspaceRoot: string;
  jobsRoot: string;
  jobTtlMs: number;
  bindingsFile: string;
  codegen: CliConfig;
  chat: CliConfig;
  maxRepairAttempts: number;
  bridgeApiVersion: number;
}

/** Invocation settings for a Claude Code CLI (or compatible) subprocess. */
export interface CliConfig {
  command: string;
  /** Base CLI flags. The prompt is always passed via stdin, never as an argument. */
  args: string[];
  timeoutMs: number;
}

/** Codegen: file-writing tools, permissions bypassed for headless, no session files. */
const DEFAULT_CODEGEN_ARGS = [
  "-p",
  "--output-format", "json",
  "--tools", "Read,Write,Edit",
  "--permission-mode", "bypassPermissions",
  "--no-session-persistence",
];

/** Chat: no tools (pure conversation), no session files. System prompt appended by the provider. */
const DEFAULT_CHAT_ARGS = [
  "-p",
  "--output-format", "json",
  "--tools", "",
  "--no-session-persistence",
];

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) throw new Error(`Env var ${name} must be an integer`);
  return parsed;
}

/** A CLI arg list overridden as a JSON array, e.g. CHAT_ARGS='["-p","--output-format","json"]'. */
function args(name: string, fallback: string[]): string[] {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((a) => typeof a !== "string")) {
    throw new Error(`Env var ${name} must be a JSON array of strings`);
  }
  return parsed;
}

/** Append `--model <value>` when the given env var is set, so the model is a single simple knob. */
function withModel(baseArgs: string[], modelEnv: string): string[] {
  const model = process.env[modelEnv];
  return model ? [...baseArgs, "--model", model] : baseArgs;
}

function resolveFromServerRoot(relative: string): string {
  return path.resolve(__dirname, "..", relative);
}

export function loadConfig(): Config {
  const command = process.env.CLI_COMMAND ?? "claude";

  return {
    port: int("PORT", 8080),
    deviceSecret: required("DEVICE_SECRET"),
    contractDir: resolveFromServerRoot(process.env.CONTRACT_DIR ?? "../contract"),
    workspaceRoot: resolveFromServerRoot(process.env.WORKSPACE_ROOT ?? "./.workspaces"),
    jobsRoot: resolveFromServerRoot(process.env.JOBS_ROOT ?? "./.jobs"),
    jobTtlMs: int("JOB_TTL_MS", 24 * 60 * 60 * 1000),
    bindingsFile: resolveFromServerRoot(process.env.BINDINGS_FILE ?? "./bindings.json"),
    codegen: {
      command: process.env.CODEGEN_COMMAND ?? command,
      args: withModel(args("CODEGEN_ARGS", DEFAULT_CODEGEN_ARGS), "CODEGEN_MODEL"),
      timeoutMs: int("CODEGEN_TIMEOUT_MS", 300_000),
    },
    chat: {
      command: process.env.CHAT_COMMAND ?? command,
      args: withModel(args("CHAT_ARGS", DEFAULT_CHAT_ARGS), "CHAT_MODEL"),
      timeoutMs: int("CHAT_TIMEOUT_MS", 120_000),
    },
    maxRepairAttempts: int("MAX_REPAIR_ATTEMPTS", 2),
    bridgeApiVersion: int("BRIDGE_API_VERSION", 1),
  };
}
