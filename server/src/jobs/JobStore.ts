import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { Job } from "./Job";

/**
 * Disk-backed repository of generation jobs. Each job is one JSON file under `dir`, so jobs
 * outlive the process; an in-memory index mirrors disk and is the authoritative source for
 * reads. Jobs past their TTL are pruned when the store is opened.
 */
export class JobStore {
  private readonly jobs = new Map<string, Job>();
  /** Serializes disk writes so concurrent updates to one job never race on rename (EPERM on Windows). */
  private writes: Promise<unknown> = Promise.resolve();

  private constructor(
    private readonly dir: string,
    private readonly ttlMs: number,
  ) {}

  /** Open the store, creating its directory and hydrating (and pruning) persisted jobs. */
  static async open(dir: string, ttlMs: number): Promise<JobStore> {
    const store = new JobStore(dir, ttlMs);
    await fs.mkdir(dir, { recursive: true });
    await store.hydrate();
    return store;
  }

  /** Record a new running job and persist it before returning. */
  async create(specId: string, name: string): Promise<Job> {
    const now = Date.now();
    const job: Job = {
      id: randomUUID(),
      specId,
      name,
      status: "running",
      stage: "queued",
      attempt: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.id, job);
    await this.persist(job);
    return job;
  }

  /** Merge a patch into a job and persist it. No-op if the job is unknown. */
  async update(id: string, patch: Partial<Job>): Promise<void> {
    const current = this.jobs.get(id);
    if (!current) return;
    const updated: Job = { ...current, ...patch, updatedAt: Date.now() };
    this.jobs.set(id, updated);
    await this.persist(updated);
  }

  get(id: string): Job | undefined {
    return this.jobs.get(id);
  }

  /** Resolve once all writes queued so far have landed on disk (for shutdown, or to observe durability). */
  async flush(): Promise<void> {
    await this.writes;
  }

  /** Queue an atomic write behind any in-flight write, and resolve when this one lands. */
  private persist(job: Job): Promise<void> {
    const write = () => this.writeAtomically(job);
    const result = this.writes.then(write, write);
    this.writes = result.catch(() => {});
    return result;
  }

  private async writeAtomically(job: Job): Promise<void> {
    const file = this.fileFor(job.id);
    const temp = `${file}.${job.updatedAt}.tmp`;
    await fs.writeFile(temp, JSON.stringify(job), "utf8");
    await fs.rename(temp, file);
  }

  /** Load persisted jobs into memory, dropping (and deleting) any past the TTL. */
  private async hydrate(): Promise<void> {
    const cutoff = Date.now() - this.ttlMs;
    for (const name of await this.jobFileNames()) {
      const file = path.join(this.dir, name);
      const job = await this.readJob(file);
      if (!job) continue;
      if (job.createdAt < cutoff) {
        await fs.rm(file, { force: true });
        continue;
      }
      this.jobs.set(job.id, job);
    }
  }

  private async jobFileNames(): Promise<string[]> {
    const entries = await fs.readdir(this.dir);
    return entries.filter((name) => name.endsWith(".json"));
  }

  /** Read one job file, tolerating a corrupt or partially written file by skipping it. */
  private async readJob(file: string): Promise<Job | null> {
    try {
      return JSON.parse(await fs.readFile(file, "utf8")) as Job;
    } catch {
      return null;
    }
  }

  private fileFor(id: string): string {
    return path.join(this.dir, `${id}.json`);
  }
}
