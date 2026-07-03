import fs from "node:fs/promises";
import path from "node:path";

/**
 * Read-only view of the files an agent produced in a job workspace. Validators depend
 * on this narrow interface, never on the filesystem directly, so they stay testable
 * against an in-memory fake.
 */
export interface ArtifactBundle {
  read(relPath: string): Promise<string | null>;
  has(relPath: string): Promise<boolean>;
  byteSize(relPath: string): Promise<number | null>;
  list(): Promise<string[]>;
}

/** ArtifactBundle backed by a real directory on disk. */
export class DirectoryBundle implements ArtifactBundle {
  constructor(private readonly dir: string) {}

  async read(relPath: string): Promise<string | null> {
    try {
      return await fs.readFile(this.resolve(relPath), "utf8");
    } catch {
      return null;
    }
  }

  async has(relPath: string): Promise<boolean> {
    return (await this.byteSize(relPath)) !== null;
  }

  async byteSize(relPath: string): Promise<number | null> {
    try {
      const stat = await fs.stat(this.resolve(relPath));
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  }

  async list(): Promise<string[]> {
    const entries = await fs.readdir(this.dir, { withFileTypes: true });
    return entries.filter((e) => e.isFile()).map((e) => e.name);
  }

  /** Confines every access to the workspace dir; rejects path traversal. */
  private resolve(relPath: string): string {
    const full = path.resolve(this.dir, relPath);
    if (full !== this.dir && !full.startsWith(this.dir + path.sep)) {
      throw new Error(`path escapes workspace: ${relPath}`);
    }
    return full;
  }
}
