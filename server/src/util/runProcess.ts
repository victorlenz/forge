import { spawn } from "node:child_process";
import { log, preview } from "./log";

export interface RunOptions {
  cwd?: string;
  timeoutMs: number;
  /** Written to the child's stdin and closed. Use for passing a prompt to a CLI. */
  input?: string;
  /** Short tag for the logs, e.g. "chat", "spec", "codegen". Defaults to the command name. */
  label?: string;
}

/**
 * Spawns a command, optionally feeds it stdin, and resolves its stdout. Rejects on a
 * non-zero exit, a spawn error, or timeout (the child is killed). No shell — args are
 * passed as an array, so nothing is interpolated or word-split. Every invocation and its
 * result (exit code, stdout/stderr previews, duration) are logged so the CLI is never a
 * black box; the full input/output previews print in verbose mode.
 */
export function runProcess(command: string, args: string[], opts: RunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const tag = opts.label ?? command;
    const startedAt = Date.now();
    log.info(`[cli:${tag}] ▶ ${command} ${args.join(" ")}`);
    if (opts.input) log.verbose(`[cli:${tag}]   stdin: ${preview(opts.input)}`);

    const child = spawn(command, args, { cwd: opts.cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      log.error(`[cli:${tag}] ✗ timed out after ${opts.timeoutMs}ms`);
      reject(new Error(`${command} timed out after ${opts.timeoutMs}ms`));
    }, opts.timeoutMs);

    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      log.error(`[cli:${tag}] ✗ spawn failed`, error);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const ms = Date.now() - startedAt;
      if (stderr.trim()) log.verbose(`[cli:${tag}]   stderr: ${preview(stderr)}`);
      if (code === 0) {
        log.info(`[cli:${tag}] ✓ exit 0 (${ms}ms)`);
        log.verbose(`[cli:${tag}]   stdout: ${preview(stdout)}`);
        resolve(stdout);
      } else {
        log.error(`[cli:${tag}] ✗ exit ${code} (${ms}ms): ${preview(stderr.trim() || stdout.trim())}`);
        reject(new Error(`${command} exited ${code}: ${stderr.trim() || stdout.trim()}`));
      }
    });

    child.stdin.end(opts.input ?? "");
  });
}
