import fs from "node:fs/promises";
import type { CliConfig } from "../config";
import type { Issue, Spec } from "../types";
import { runProcess } from "../util/runProcess";
import type { CodegenEngine, CodegenResult } from "./CodegenEngine";

/**
 * Runs a headless coding-agent CLI (MVP: `claude -p`) inside the job workspace. The prompt
 * goes in on stdin; the CLI reads the contract and rules from CLAUDE.md in the cwd and writes
 * the artifact files. Flags live in config so the engine stays swappable.
 *
 * The default flags grant only Read/Write/Edit and bypass permission prompts — appropriate
 * for an isolated, throwaway workspace. Confirm at deploy time that the workspace is also
 * OS-sandboxed (no access to server files/keys/network beyond a job's needs).
 */
export class ClaudeCodeEngine implements CodegenEngine {
  readonly name = "claude-code-cli";

  constructor(private readonly config: CliConfig) {}

  async generate(workspaceDir: string, spec: Spec, repairErrors?: Issue[]): Promise<CodegenResult> {
    const prompt = this.buildPrompt(spec, repairErrors);
    const logs = await runProcess(this.config.command, this.config.args, {
      cwd: workspaceDir,
      timeoutMs: this.config.timeoutMs,
      input: prompt,
      label: "codegen",
    });
    const files = await this.listGenerated(workspaceDir);
    return { files, logs };
  }

  private buildPrompt(spec: Spec, repairErrors?: Issue[]): string {
    const lines = [
      "Build the artifact described in spec.json, following every rule in CLAUDE.md.",
      "The API you may call is defined in contract/bridge.d.ts. Study contract/examples for the expected shape.",
      spec.type === "A"
        ? "Produce: artifact.html, manifest.json, and smoke.test.js in the workspace root."
        : "Produce: config.json and manifest.json in the workspace root. No HTML, no runtime code.",
    ];
    if (repairErrors?.length) {
      lines.push(
        "",
        "The previous attempt failed validation. Fix exactly these problems and regenerate:",
        ...repairErrors.map((e) => `- [${e.code}] ${e.message}${e.path ? ` (at ${e.path})` : ""}`),
      );
    }
    return lines.join("\n");
  }

  /** Files the agent left in the workspace root, excluding the seeded inputs. */
  private async listGenerated(dir: string): Promise<string[]> {
    const seeded = new Set(["spec.json", "CLAUDE.md", "contract"]);
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && !seeded.has(e.name)).map((e) => e.name);
  }
}
