// Quotes, submissions, receipts, tail frames and downloads.
import { StudioCore } from './core.ts';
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

export class ProductionService {
  private readonly core: StudioCore;

  constructor(core: StudioCore) {
    this.core = core;
  }

  async quoteBatch(
    sessionId: string,
    args: { revision: string; shotIds: string[]; projectId: number; workspaceDir?: string }
  ): Promise<BatchQuote> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      assertCondition(
        stored.plan.selectedProject?.id === args.projectId,
        'SCOPE_CHANGED',
        '目标项目已变化，请重新匹配项目并编排'
      );
      const { client, connection } = await this.core.buildClient({ requireAuth: true });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const ownerScope = this.core.ownerScopeFor(connection, args.projectId);
      assertCondition(stored.plan.ownerScope === ownerScope, 'SCOPE_CHANGED', '工程所属账号或项目已变化，请重新编排');
      const modelPool = await this.core.getModelPool(client!, connection);
      assertCondition(
        !(await this.core.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)),
        'REVISION_CONFLICT',
        '请先在面板刷新并复核恢复的历史图库'
      );
      const chosen = new Set(args.shotIds);
      assertCondition(
        !stored.plan.shots.some((s) => chosen.has(s.id) && s.issues.some((i) => i.code === 'EDIT_NEEDS_REVIEW')),
        'REVISION_CONFLICT',
        '请先核对并保存变更后的手工分镜'
      );
      const refs = stored.plan.shots
        .filter((s) => chosen.has(s.id))
        .flatMap((s) => s.references)
        .filter((r) => r.source === 'cloud');
      if (refs.length) {
        const live = await client.listProjectAssets(args.projectId);
        const catalog = new Map(live.items.map((a) => [a.refKey, a]));
        for (const r of refs) {
          const asset = catalog.get(r.refKey);
          assertCondition(
            asset && asset.url === r.url && asset.digest === r.digest,
            'REVISION_CONFLICT',
            `云端参考图已变化或不可见：${r.label}，请先刷新图库并重排`
          );
        }
      }
      this.core.say(workspaceRoot, '正在上传参考图并核算积分');
      const uploader = new LingjuUploader(client!, this.core.fetchImpl, this.core.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      const batch = await createBatchQuote(
        {
          workspaceRoot,
          ownerScope,
          project: stored.plan.selectedProject!,
          client: client!,
          uploader,
          bindingManager,
          repository: repo,
          modelPool
        },
        stored.plan,
        args.shotIds
      );
      assertCondition(
        connection.points == null || connection.points >= batch.totalPoints,
        'BUDGET_EXCEEDED',
        '当前可用积分低于本批最高报价，请减少勾选数量'
      );
      this.core.quotesBySession.set(sessionId, {
        batch: structuredClone(batch),
        workspaceRoot,
        accountId: connection.accountId
      });
      return batch;
    });
  }

  async submitBatch(
    sessionId: string,
    args: { token: string; maxBudgetPoints: number; workspaceDir?: string }
  ): Promise<{ submitted: VideoJobRecord[]; failed: { shotId: string; error: string }[] }> {
    const cached = this.core.quotesBySession.get(sessionId);
    assertCondition(
      cached && cached.batch.token === args.token && Date.now() < cached.batch.expiresAt,
      'QUOTE_EXPIRED',
      '报价已失效，请重新核算'
    );
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    assertCondition(cached!.workspaceRoot === workspaceRoot, 'SCOPE_CHANGED', '工作区已切换，请重新核算');
    this.core.quotesBySession.delete(sessionId);

    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(
        stored.plan.revision === cached!.batch.planRevision,
        'REVISION_CONFLICT',
        '稿件已变化，请重新核算'
      );
      const { client, connection } = await this.core.buildClient({ requireAuth: true });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const ownerScope = this.core.ownerScopeFor(connection, cached.batch.project.id);
      assertCondition(
        ownerScope === cached.batch.ownerScope &&
          stored.plan.ownerScope === ownerScope &&
          stored.plan.selectedProject?.id === cached.batch.project.id &&
          cached.accountId === connection.accountId,
        'SCOPE_CHANGED',
        '核价后账号、服务器或项目已切换，请重新核价'
      );
      assertCondition(
        connection.points == null || connection.points >= cached.batch.totalPoints,
        'BUDGET_EXCEEDED',
        '当前可用积分低于本批报价，请重新核价'
      );
      const modelPool = await this.core.getModelPool(client!, connection);
      const uploader = new LingjuUploader(client!, this.core.fetchImpl, this.core.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      return submitBatchQuote(
        {
          workspaceRoot,
          ownerScope,
          project: cached!.batch.project,
          client: client!,
          uploader,
          bindingManager,
          repository: repo,
          modelPool
        },
        stored.plan,
        cached!.batch,
        args.token,
        args.maxBudgetPoints,
        { onProgress: (msg) => this.core.say(workspaceRoot, msg) }
      );
    });
  }

  async syncJobs(
    sessionId: string,
    args: { downloadVideos?: boolean; outputDir?: string; workspaceDir?: string } = {}
  ): Promise<VideoJobRecord[]> {
    return (await this.syncReport(sessionId, args)).jobs;
  }

  async syncReport(
    sessionId: string,
    args: {
      workspaceDir?: string;
      projectId?: number;
      downloadVideos?: boolean;
      outputDir?: string;
      pollOnly?: boolean;
    } = {},
    signal?: AbortSignal
  ): Promise<SyncBatchResult> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      const { client, connection } = await this.core.buildClient({ requireAuth: true, signal });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const projectId = stored.plan?.selectedProject?.id;
      assertCondition(projectId, 'INVALID_INPUT', '请先选择灵矩项目并生成编排');
      const ownerScope = this.core.ownerScopeFor(connection, projectId);
      assertCondition(
        stored.plan?.ownerScope === ownerScope && (args.projectId === undefined || args.projectId === projectId),
        'SCOPE_CHANGED',
        '账号或项目已变化，请先重新编排'
      );
      const extract = !args.pollOnly && args.downloadVideos === true;
      if (extract)
        assertCondition(
          !(await this.core.pendingRestore(workspaceRoot, stored.plan!, stored.options, connection)),
          'REVISION_CONFLICT',
          '请先复核迁移图库，普通下载可直接使用'
        );
      const modelPool = extract ? await this.core.getModelPool(client, connection) : [];
      const uploader = new LingjuUploader(client!, this.core.fetchImpl, this.core.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      const outputDir = this.core.normalizeOutputDir(
        workspaceRoot,
        args.outputDir ?? (stored.options as PlanOptions).outputDir
      );
      const options: PlanOptions = { ...(stored.options as PlanOptions), outputDir };
      const syncResult = await syncOwnerJobs(
        {
          workspaceRoot,
          ownerScope,
          project: stored.plan!.selectedProject!,
          client: client!,
          uploader,
          bindingManager,
          repository: repo,
          modelPool,
          planDir: outputDir
        },
        {
          downloadVideos: extract,
          pollOnly: Boolean(args.pollOnly),
          signal,
          ffmpegPath: this.core.cfg.ffmpegPath,
          fetchImpl: this.core.fetchImpl,
          plan: stored.plan ?? undefined,
          onProgress: (msg: string) => this.core.say(workspaceRoot, msg)
        }
      );
      let planToSave = stored.plan;
      if (syncResult.extractedTails.length > 0 && stored.plan) {
        // Rebuild plan so continuation shots unlock tail frame slots
        const registry = await this.core.templates();
        assertCondition(
          sha256Hex(await readFile(await assertPathInsideWorkspace(workspaceRoot, stored.plan.scriptName))) ===
            stored.plan.sourceDigest,
          'REVISION_CONFLICT',
          '剧本已更新，原计划未被尾帧同步覆盖，请重新预览'
        );
        planToSave = await buildProjectPlan({
          workspaceRoot,
          ownerScope,
          options,
          selectedProject: stored.plan.selectedProject,
          cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
          cloudSyncNotes: stored.plan.syncNotes,
          modelPool,
          templates: registry,
          tailFrames: repo.getTailFramesMap()
        });
      }
      if (planToSave && stored.plan)
        assertCondition(
          planToSave.sourceDigest === stored.plan.sourceDigest,
          'REVISION_CONFLICT',
          '同步期间剧本已变，当前计划未覆盖'
        );
      const outputDirChanged = outputDir !== (stored.options as PlanOptions).outputDir;
      if (outputDirChanged && planToSave) planToSave = { ...planToSave, revision: planRevision(planToSave, options) };
      if (extract && (syncResult.extractedTails.length > 0 || outputDirChanged)) {
        await repo.saveWorkspaceState({ options, plan: planToSave });
      }
      return syncResult;
    });
  }

  async ensureSnippet(sessionId: string, args: { workspaceDir?: string } = {}): Promise<{ id: number; name: string }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const stored = await this.core.ownedState(await this.core.repositoryFor(workspaceRoot), workspaceRoot);
      assertCondition(stored.plan?.selectedProject, 'INVALID_INPUT', '请先选择灵矩项目并生成编排');
      const { client, connection } = await this.core.buildClient({ requireAuth: true });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const ownerScope = this.core.ownerScopeFor(connection, stored.plan.selectedProject.id);
      const modelPool = await this.core.getModelPool(client!, connection);
      const uploader = new LingjuUploader(client!, this.core.fetchImpl, this.core.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      const repo = await this.core.repositoryFor(workspaceRoot);
      return ensureDedicatedSnippet({
        workspaceRoot,
        ownerScope,
        project: stored.plan.selectedProject,
        client: client!,
        uploader,
        bindingManager,
        repository: repo,
        modelPool
      });
    });
  }

  async downloadVideos(
    sessionId: string,
    args: { workspaceDir?: string; projectId?: number; outputDir?: string; requestIds?: string[]; all?: boolean },
    signal?: AbortSignal
  ): Promise<DownloadReport> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repository = await this.core.repositoryFor(workspaceRoot);
      const state = await this.core.ownedState(repository, workspaceRoot);
      const project = state.selectedProject ?? state.plan?.selectedProject;
      assertCondition(
        project && (args.projectId === undefined || args.projectId === project.id),
        'SCOPE_CHANGED',
        '请核对当前项目后重新下载'
      );
      const { connection } = await this.core.buildClient({ requireAuth: true, signal });
      assertCondition(connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请登录灵矩');
      const scope = this.core.ownerScopeFor(connection, project.id);
      const ids = args.requestIds;
      assertCondition(
        args.all === true
          ? ids === undefined
          : Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length,
        'INVALID_INPUT',
        '请明确选择下载的回执，或选择全部成功成片'
      );
      const wanted = ids && new Set(ids);
      const jobs = repository
        .listJobsByOwner(scope)
        .filter((j) => j.projectId === project.id && j.status === 'succeeded' && (!wanted || wanted.has(j.requestId)));
      assertCondition(
        jobs.length && (!wanted || jobs.length === wanted.size),
        'INVALID_INPUT',
        '没有匹配的成功版本，请核对项目与回执'
      );
      return downloadFinishedVideos({
        workspaceRoot,
        jobs,
        repository,
        signal,
        outputDir: this.core.normalizeOutputDir(workspaceRoot, args.outputDir ?? state.options.outputDir),
        fetchImpl: this.core.fetchImpl,
        extraAllowedHosts: this.core.cfg.extraMediaHosts
      });
    });
  }
}
