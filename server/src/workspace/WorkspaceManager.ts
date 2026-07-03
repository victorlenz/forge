import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Spec } from "../types";
import { DirectoryBundle } from "./ArtifactBundle";

/** A throwaway per-job directory: contract template + spec.json, ready for the agent. */
export interface Workspace {
  readonly dir: string;
  readonly bundle: DirectoryBundle;
  cleanup(): Promise<void>;
}

/**
 * Creates and tears down isolated generation workspaces. Each job gets a fresh directory
 * seeded with the contract (so the agent knows the rules and API) plus the spec. The
 * agent never sees server code, keys, or other jobs.
 */
export class WorkspaceManager {
  constructor(
    private readonly contractDir: string,
    private readonly root: string,
  ) {}

  async create(spec: Spec): Promise<Workspace> {
    await fs.mkdir(this.root, { recursive: true });
    const dir = await fs.mkdtemp(path.join(this.root, `job-${spec.id}-`));

    await this.seedContract(dir);
    await fs.writeFile(path.join(dir, "spec.json"), JSON.stringify(spec, null, 2), "utf8");

    return {
      dir,
      bundle: new DirectoryBundle(dir),
      cleanup: () => fs.rm(dir, { recursive: true, force: true }),
    };
  }

  /** Copy the contract in, and expose AGENTS.md as CLAUDE.md so the CLI reads it as instructions. */
  private async seedContract(dir: string): Promise<void> {
    await fs.cp(this.contractDir, path.join(dir, "contract"), { recursive: true });
    const agents = await fs.readFile(path.join(this.contractDir, "AGENTS.md"), "utf8");
    await fs.writeFile(path.join(dir, "CLAUDE.md"), agents, "utf8");
  }

  /** Best-effort tempdir root under the OS temp dir, for callers without a configured root. */
  static defaultRoot(): string {
    return path.join(os.tmpdir(), "forge-workspaces");
  }
}
