// Infrastructure shared by the host domain services: identity, locking, caches,
// repository access, and credential-bound Lingju clients.
import { readFile, readdir, mkdir, appendFile, writeFile, mkdtemp, rm, stat, lstat } from 'node:fs/promises';
import { detectMediaFormat } from '../shared/media-domains.ts';
import { downloadFinishedVideos, type DownloadReport } from '../lingju/downloads.ts';
import { renderBlockingPlate } from '../blocking/plate.ts';
import { applyDirectionEdits } from '../core/direction-edits.ts';
import { scanLocalAssets } from '../core/asset-matcher.ts';
import { planQueue } from '../core/production-queue.ts';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  AssetKind,
  BatchQuote,
  CatalogAsset,
  LingjuConnectionState,
  LingjuProjectSummary,
  LingjuServerId,
  PlanOptions,
  ProjectPlan,
  PromptTemplate,
  ShotPlan,
  StudioViewSnapshot,
  VideoJobRecord,
  VideoModelSpec
} from '../shared/types.ts';
import { assertCondition, JiangxuError } from '../shared/errors.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { planRevision } from '../core/plan-revision.ts';
import { LingjuAuthBridge, type CredentialsServiceLike } from '../lingju/auth-bridge.ts';
import { LingjuClient } from '../lingju/client.ts';
import { LingjuUploader } from '../lingju/uploader.ts';
import { LingmengBindingManager } from '../lingju/bindings.ts';
import {
  createBatchQuote,
  ensureDedicatedSnippet,
  submitBatchQuote,
  syncOwnerJobs,
  type SyncBatchResult
} from '../lingju/pipeline.ts';
import { StudioRepository } from '../storage/repository.ts';
import { queryShelf, singleEntry, SCRIPT_MAX } from '../storage/archive.ts';
import type { ShelfQuery, ShelfPage } from '../shared/archive.ts';
import { scanDigest, scanAssetFolder, uploadAssetFolderToLingju, uploadSingleAssetToLingju } from '../lingju/assets.ts';
import { parseEpisodeSelection } from '../shared/episodes.ts';
import { assertPathInsideWorkspace, buildProjectPlan, listWorkspaceScripts } from '../core/planner.ts';
import { PromptTemplateRegistry } from '../core/templates.ts';
import { buildIssueReport } from '../core/issue-report.ts';
import type { JiangxuConfig } from './config.ts';
import { DEFAULT_CONFIG, resolveConfig } from './config.ts';

export interface ServiceContext {
  dataDir: string;
  credentials?: CredentialsServiceLike;
  config?: Partial<JiangxuConfig>;
  fetchImpl?: typeof fetch;
  getWorkspaceDir: (sessionId: string) => Promise<string> | string;
  pickFolder?: (signal?: AbortSignal) => Promise<string | null>;
}

interface QuoteCacheEntry {
  batch: BatchQuote;
  accountId?: string;
  workspaceRoot: string;
}

export class StudioCore {
  readonly cfg: JiangxuConfig & typeof DEFAULT_CONFIG;
  readonly authBridge: LingjuAuthBridge;
  readonly repositories = new Map<string, StudioRepository>();
  readonly quotesBySession = new Map<string, QuoteCacheEntry>();
  readonly locks = new Set<string>();
  readonly progressByKey = new Map<string, string>();
  readonly modelCache = new Map<string, { at: number; models: VideoModelSpec[] }>();
  readonly userInfoCache = new Map<string, { at: number; id: number; points: number | null; nickname?: string }>();
  templatesPromise: Promise<PromptTemplateRegistry> | null = null;
  readonly dataDir: string;
  readonly getWorkspaceDir: (sessionId: string) => Promise<string> | string;
  readonly fetchImpl?: typeof fetch;
  readonly pickFolderImpl?: (signal?: AbortSignal) => Promise<string | null>;

  constructor(ctx: ServiceContext) {
    this.cfg = resolveConfig(ctx.config);
    this.authBridge = new LingjuAuthBridge(ctx.credentials);
    this.dataDir = ctx.dataDir;
    this.getWorkspaceDir = ctx.getWorkspaceDir;
    this.fetchImpl = ctx.fetchImpl;
    this.pickFolderImpl = ctx.pickFolder;
  }

  async pickFolder(_sessionId: string, signal?: AbortSignal): Promise<{ path: string | null }> {
    if (!this.pickFolderImpl) return { path: null };
    const path = await this.pickFolderImpl(signal);
    return { path: path ?? null };
  }

  async repositoryFor(workspaceRoot: string): Promise<StudioRepository> {
    const key = process.platform === 'win32' ? workspaceRoot.toLowerCase() : workspaceRoot;
    let repo = this.repositories.get(key);
    if (!repo) {
      const dir = join(this.dataDir, 'workspaces', sha256Hex(key).slice(0, 24));
      await mkdir(dir, { recursive: true });
      repo = new StudioRepository(dir);
      await repo.ensureLoaded();
      this.repositories.set(key, repo);
    }
    return repo;
  }

  async ownedState(repo: StudioRepository, root: string) {
    const state = await repo.readWorkspaceState();
    const plan = state.plan;
    if (!plan) return state;
    const sameRoot =
      process.platform === 'win32'
        ? plan.workspaceRoot.toLowerCase() === root.toLowerCase()
        : plan.workspaceRoot === root;
    assertCondition(sameRoot, 'WORKSPACE_ACCESS_DENIED', '记录的工程目录与当前目录不一致');
    if (plan.selectedProject) {
      const connection = await this.authBridge.connectionState();
      assertCondition(
        connection.status === 'connected' &&
          plan.ownerScope === this.ownerScopeFor(connection, plan.selectedProject.id) &&
          (!state.selectedProject || state.selectedProject.id === plan.selectedProject.id),
        'SCOPE_CHANGED',
        '当前账号与原工程不一致，请登录原账号或选择其他目录'
      );
    } else assertCondition(plan.ownerScope === 'local', 'SCOPE_CHANGED', '未能验证工程归属');
    return state;
  }

  async templates(): Promise<PromptTemplateRegistry> {
    if (!this.templatesPromise) {
      const custom: PromptTemplate[] = [];
      if (this.cfg.templatesFile) {
        try {
          const raw = await readFile(this.cfg.templatesFile, 'utf8');
          const arr = JSON.parse(raw) as PromptTemplate[];
          if (Array.isArray(arr)) custom.push(...arr);
        } catch {
          // Ignore missing optional custom templates file
        }
      }
      this.templatesPromise = PromptTemplateRegistry.loadDefault(custom);
    }
    return this.templatesPromise;
  }

  async buildClient(
    opts: { requireAuth?: boolean; preferredServer?: LingjuServerId; signal?: AbortSignal } = {}
  ): Promise<{
    connection: LingjuConnectionState;
    client?: LingjuClient;
    ownerScope: string;
    server: LingjuServerId;
  }> {
    const session = await this.authBridge.resolveSession(opts.preferredServer);
    const state: LingjuConnectionState = {
      status: session.connected ? 'connected' : 'login_required',
      server: session.server,
      baseUrl: session.baseUrl,
      workbenchUrl: session.workbenchUrl,
      accountKey: session.accountKey,
      accountId: session.accountId,
      accountName: session.accountName,
      points: null,
      message: session.message
    };
    if (session.connected && session.token) {
      try {
        const client = new LingjuClient({
          baseUrl: session.baseUrl,
          token: session.token,
          signal: opts.signal,
          fetchImpl: this.fetchImpl,
          extraAllowedMediaHosts: this.cfg.extraMediaHosts ?? []
        });
        const infoCacheKey = `${session.baseUrl}|${session.accountKey ?? session.accountName ?? ''}|${session.accountId ?? ''}`;
        let info = this.userInfoCache.get(infoCacheKey);
        if (opts.requireAuth || !info || Date.now() - info.at > 5000) {
          const fresh = await client.userInfo();
          info = { at: Date.now(), id: fresh.id, points: fresh.points, nickname: fresh.nickname };
          this.userInfoCache.set(infoCacheKey, info);
        }
        state.points = info.points;
        if (Number.isSafeInteger(info.id) && info.id > 0) state.accountId = String(info.id);
        if (!state.accountName && info.nickname) state.accountName = info.nickname;
        const ownerScope = sha256Hex([
          session.accountKey ?? session.accountName ?? 'anon',
          session.server,
          session.baseUrl
        ]).slice(0, 24);
        return { connection: state, client, ownerScope, server: session.server };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          connection: { ...state, status: msg.includes('登录') ? 'login_required' : 'error', message: msg },
          client: undefined,
          ownerScope: 'anonymous',
          server: session.server
        };
      }
    }
    return { connection: state, client: undefined, ownerScope: 'anonymous', server: session.server };
  }

  ownerScopeFor(connection: LingjuConnectionState, projectId: number): string {
    return sha256Hex([connection.accountKey ?? connection.accountName ?? 'anon', connection.server, projectId]).slice(
      0,
      24
    );
  }

  async getModelPool(
    client: LingjuClient,
    connection: LingjuConnectionState,
    force = false
  ): Promise<VideoModelSpec[]> {
    const key = `${connection.server}|${connection.accountKey ?? connection.accountName ?? ''}`;
    const cached = this.modelCache.get(key);
    if (!force && cached && Date.now() - cached.at < 60_000) return cached.models;
    const models = await client.listVideoModels();
    this.modelCache.set(key, { at: Date.now(), models });
    return models;
  }

  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    key = process.platform === 'win32' ? resolve(key).toLowerCase() : resolve(key);
    if (this.locks.has(key)) {
      throw new JiangxuError('LOCK_BUSY', '当前工程正在执行操作，请稍候重试');
    }
    this.locks.add(key);
    try {
      return await fn();
    } finally {
      this.locks.delete(key);
    }
  }

  progress(workspaceRoot: string): string {
    const key = process.platform === 'win32' ? workspaceRoot.toLowerCase() : workspaceRoot;
    return this.progressByKey.get(key) ?? '';
  }

  async recordError(action: string, error: unknown): Promise<void> {
    try {
      await mkdir(this.dataDir, { recursive: true });
      const code = error instanceof JiangxuError ? `${error.code}: ` : '';
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      await appendFile(
        join(this.dataDir, 'errors.log'),
        `${new Date().toISOString()} [${action}] ${code}${detail}\n`,
        'utf8'
      );
    } catch {
      // Diagnostics must never mask the RPC error response.
    }
  }

  say(workspaceRoot: string, text: string): void {
    const key = process.platform === 'win32' ? workspaceRoot.toLowerCase() : workspaceRoot;
    this.progressByKey.set(key, text);
  }

  async recoveredWorkspaces(connection: LingjuConnectionState) {
    if (connection.status !== 'connected') return [];
    try {
      const index = JSON.parse(await readFile(join(this.dataDir, 'recovered.v1.json'), 'utf8'));
      if (index.version !== 1 || !Array.isArray(index.items)) return [];
      return index.items
        .filter(
          (r: any) =>
            r &&
            typeof r.path === 'string' &&
            isAbsolute(r.path) &&
            Number.isSafeInteger(r.projectId) &&
            typeof r.name === 'string' &&
            r.ownerScope === this.ownerScopeFor(connection, r.projectId)
        )
        .map(({ path, projectId, name, restoredRevision }: any) => ({
          path,
          projectId,
          name,
          restoredRevision
        })) as NonNullable<StudioViewSnapshot['restored']>;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new JiangxuError('INVALID_INPUT', '恢复目录索引读取失败，请核对备份后重试');
    }
  }

  async pendingRestore(
    root: string,
    plan: ProjectPlan,
    options: Partial<PlanOptions>,
    connection: LingjuConnectionState
  ) {
    const entry = (await this.recoveredWorkspaces(connection)).find(
      (r) => resolve(r.path).toLowerCase() === resolve(root).toLowerCase() && r.projectId === plan.selectedProject?.id
    );
    const review = options.catalogReview;
    return entry &&
      !(
        review &&
        review.ownerScope === plan.ownerScope &&
        review.scriptDigest === plan.sourceDigest &&
        review.originalRevision === entry.restoredRevision
      )
      ? entry
      : undefined;
  }

  async recentProjects(connection: LingjuConnectionState): Promise<NonNullable<StudioViewSnapshot['recent']>> {
    if (connection.status !== 'connected') return [];
    const dir = join(this.dataDir, 'workspaces');
    const list = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const hits = [];
    for (const entry of list.filter((e) => e.isDirectory() && /^[a-f0-9]{24}$/.test(e.name)).slice(0, 48)) {
      try {
        const file = join(dir, entry.name, 'workspace-state.v1.json');
        const info = await lstat(file);
        if (info.isFile() && info.size <= 32 * 1024 * 1024) hits.push({ file, mtime: info.mtimeMs, key: entry.name });
      } catch {
        /* A removed project is not a failed landing page. */
      }
    }
    const result: NonNullable<StudioViewSnapshot['recent']> = [];
    for (const hit of hits.sort((a, b) => b.mtime - a.mtime).slice(0, 10)) {
      try {
        const { plan } = JSON.parse(await readFile(hit.file, 'utf8')) as { plan: ProjectPlan | null };
        if (
          !plan?.selectedProject ||
          !plan.shots?.length ||
          typeof plan.scriptName !== 'string' ||
          !isAbsolute(plan.workspaceRoot)
        )
          continue;
        const projectId = plan.selectedProject.id;
        if (plan.ownerScope !== this.ownerScopeFor(connection, projectId) || !Number.isSafeInteger(projectId)) continue;
        if (
          sha256Hex(process.platform === 'win32' ? plan.workspaceRoot.toLowerCase() : plan.workspaceRoot).slice(
            0,
            24
          ) !== hit.key
        )
          continue;
        result.push({ path: plan.workspaceRoot, script: plan.scriptName, shots: plan.shots.length, projectId });
        if (result.length >= 3) break;
      } catch {
        /* Ignore incomplete or incompatible states. */
      }
    }
    return result;
  }

  async resolveWorkspaceRoot(sessionId: string, override?: string): Promise<string> {
    const dir = override?.trim() || (await this.getWorkspaceDir(sessionId));
    assertCondition(Boolean(dir), 'INVALID_INPUT', '请先选择有效的制作工程文件夹');
    assertCondition(
      isAbsolute(dir) && (await stat(dir)).isDirectory(),
      'INVALID_INPUT',
      '请指定本机已有的工程文件夹绝对路径'
    );
    return resolve(dir);
  }

  normalizeOutputDir(workspaceRoot: string, input?: string): string {
    const workspaceAbs = resolve(workspaceRoot);
    const raw = (typeof input === 'string' ? input.trim() : '') || '匠序/成片与尾帧';
    const target = isAbsolute(raw) ? resolve(raw) : resolve(workspaceAbs, raw);
    if (target !== workspaceAbs && !target.startsWith(workspaceAbs + sep)) {
      throw new JiangxuError('INVALID_INPUT', '成片/尾帧存储文件夹必须位于工程目录内');
    }
    const rel = relative(workspaceAbs, target).replaceAll('\\', '/');
    return rel || '.';
  }
}
