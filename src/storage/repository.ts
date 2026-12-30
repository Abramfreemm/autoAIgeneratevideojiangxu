import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { saveCheckpoint, storeScript } from './archive.ts';
import { assertCondition } from '../shared/errors.ts';
import { canonicalStringify } from '../shared/crypto.ts';
import type {
  AutoRunLogEntry,
  LingjuProjectSummary,
  PlanOptions,
  ProjectPlan,
  TailFrameCacheEntry,
  VideoJobRecord
} from '../shared/types.ts';

export interface StoredWorkspaceState {
  schemaVersion: 1;
  options: Partial<PlanOptions>;
  plan: ProjectPlan | null;
  selectedProject?: LingjuProjectSummary;
  updatedAt: number;
}

/**
 * Persistent storage repository for Jiangxu commercial edition.
 * Uses JSON-per-workspace atomic files with schema versioning (zero native addon friction across Windows/macOS/Linux).
 */
export class StudioRepository {
  private readonly baseDir: string;
  private readonly memoryJobs = new Map<string, VideoJobRecord>();
  private readonly memoryTails = new Map<string, TailFrameCacheEntry>();
  private loadedFromDisk = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  private autoLogChain: Promise<void> = Promise.resolve();

  private statePath(): string {
    return join(this.baseDir, 'workspace-state.v1.json');
  }

  private jobsPath(): string {
    return join(this.baseDir, 'jobs.v1.json');
  }

  private tailsPath(): string {
    return join(this.baseDir, 'tail-frames.v1.json');
  }

  async ensureLoaded(): Promise<void> {
    if (this.loadedFromDisk) return;
    this.loadedFromDisk = true;
    try {
      const rawJobs = JSON.parse(await readFile(this.jobsPath(), 'utf8')) as Record<string, VideoJobRecord>;
      for (const [k, v] of Object.entries(rawJobs)) this.memoryJobs.set(k, v);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    try {
      const rawTails = JSON.parse(await readFile(this.tailsPath(), 'utf8')) as Record<string, TailFrameCacheEntry>;
      for (const [k, v] of Object.entries(rawTails)) this.memoryTails.set(k, v);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }

  async readWorkspaceState(): Promise<StoredWorkspaceState> {
    try {
      const raw = await readFile(this.statePath(), 'utf8');
      const parsed = JSON.parse(raw) as StoredWorkspaceState;
      if (parsed.schemaVersion === 1) return parsed;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    return { schemaVersion: 1, options: {}, plan: null, updatedAt: Date.now() };
  }

  private autoLogPath(): string {
    return join(this.baseDir, 'auto-runs.v1.json');
  }

  /** Append one audit entry for the full-auto production loop (last 1000 entries kept). */
  async appendAutoLog(entry: AutoRunLogEntry): Promise<void> {
    const task = this.autoLogChain.then(async () => {
      let list: AutoRunLogEntry[] = [];
      try {
        const parsed = JSON.parse(await readFile(this.autoLogPath(), 'utf8')) as unknown;
        if (Array.isArray(parsed)) list = parsed as AutoRunLogEntry[];
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      }
      list.push(entry);
      await this.atomicWriteImpl(this.autoLogPath(), list.slice(-1000));
    });
    this.autoLogChain = task.catch(() => {});
    return task;
  }

  async readAutoLog(): Promise<AutoRunLogEntry[]> {
    try {
      const parsed = JSON.parse(await readFile(this.autoLogPath(), 'utf8')) as unknown;
      return Array.isArray(parsed) ? (parsed as AutoRunLogEntry[]) : [];
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  async checkpoint(state: StoredWorkspaceState) {
    await this.ensureLoaded();
    assertCondition(state.plan, 'INVALID_INPUT', '工程尚未编排');
    return saveCheckpoint(this.baseDir, state, this.listJobsByOwner(state.plan.ownerScope));
  }

  async archiveScript(root: string, owner: string, script: string, data: Buffer, project?: LingjuProjectSummary) {
    return storeScript(this.baseDir, root, owner, script, data, project);
  }

  async saveWorkspaceState(state: Omit<StoredWorkspaceState, 'schemaVersion' | 'updatedAt'>): Promise<void> {
    // Serialize the backup and the write together: a later save cannot skip an intermediate version.
    const publish = async () => {
      const previous = await this.readWorkspaceState();
      if (
        previous.plan &&
        (canonicalStringify(previous.options) !== canonicalStringify(state.options) ||
          previous.plan.revision !== state.plan?.revision ||
          previous.plan.scriptName !== state.plan?.scriptName ||
          previous.plan.ownerScope !== state.plan?.ownerScope ||
          previous.plan.sourceDigest !== state.plan?.sourceDigest)
      ) {
        await this.checkpoint(previous);
      }
      const selectedProject = state.selectedProject ?? state.plan?.selectedProject ?? previous.selectedProject;
      await this.atomicWriteImpl(this.statePath(), {
        schemaVersion: 1,
        options: state.options,
        plan: state.plan,
        ...(selectedProject ? { selectedProject } : {}),
        updatedAt: Date.now()
      });
    };
    const write = this.writeChain.then(publish, publish);
    this.writeChain = write.catch(() => {});
    await write;
  }

  /** Clear the current project/plan and local job state; archived snapshots and local media stay untouched. */
  async resetWorkspaceState(): Promise<void> {
    await this.ensureLoaded();
    this.memoryJobs.clear();
    this.memoryTails.clear();
    await this.atomicWriteImpl(this.statePath(), {
      schemaVersion: 1,
      options: {},
      plan: null,
      updatedAt: Date.now()
    });
    await rm(this.jobsPath(), { force: true });
    await rm(this.tailsPath(), { force: true });
  }

  private async atomicWrite(filePath: string, value: unknown): Promise<void> {
    const run = this.writeChain.then(
      () => this.atomicWriteImpl(filePath, value),
      () => this.atomicWriteImpl(filePath, value)
    );
    this.writeChain = run.catch(() => {});
    await run;
  }

  private async atomicWriteImpl(filePath: string, value: unknown): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
    let lastError: unknown;
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        await rename(tmp, filePath);
        return;
      } catch (err) {
        lastError = err;
        const code = (err as NodeJS.ErrnoException).code;
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')) throw err;
        await new Promise((resolve) => setTimeout(resolve, 15 + attempt * 15));
      }
    }
    throw lastError;
  }

  async upsertJob(job: VideoJobRecord): Promise<void> {
    await this.ensureLoaded();
    this.memoryJobs.set(job.requestId, job);
    await this.flushJobs();
  }

  private async flushJobs(): Promise<void> {
    const obj = Object.fromEntries(this.memoryJobs.entries());
    await this.atomicWrite(this.jobsPath(), obj);
  }

  async getJob(requestId: string): Promise<VideoJobRecord | undefined> {
    await this.ensureLoaded();
    return this.memoryJobs.get(requestId);
  }

  listJobsByOwner(ownerScope: string): VideoJobRecord[] {
    return [...this.memoryJobs.values()]
      .filter((j) => j.ownerScope === ownerScope)
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async putTailFrame(entry: TailFrameCacheEntry): Promise<void> {
    await this.ensureLoaded();
    this.memoryTails.set(entry.lineage, entry);
    await this.atomicWrite(this.tailsPath(), Object.fromEntries(this.memoryTails.entries()));
  }

  getTailFramesMap(): Map<string, TailFrameCacheEntry> {
    return new Map(this.memoryTails.entries());
  }
}
