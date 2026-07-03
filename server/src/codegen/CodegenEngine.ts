import type { Issue, Spec } from "../types";

export interface CodegenResult {
  /** Relative paths the engine wrote into the workspace. */
  files: string[];
  /** Raw agent output, for diagnostics. */
  logs: string;
}

/**
 * Turns a spec into artifact files inside a prepared workspace. The one seam between the
 * orchestrator and whatever coding agent is configured — swapping engines (Claude Code CLI,
 * OpenCode, a remote service) is a matter of providing a different implementation.
 *
 * On a repair pass, `repairErrors` carries the validator failures from the previous attempt
 * so the engine can fix them.
 */
export interface CodegenEngine {
  readonly name: string;
  generate(workspaceDir: string, spec: Spec, repairErrors?: Issue[]): Promise<CodegenResult>;
}
