// Workspace view, plan preview/commit, reference binding, manual edits and reports.
import { StudioCore } from './core.ts';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

import { renderBlockingPlate } from '../blocking/plate.ts';
import { applyDirectionEdits } from '../core/direction-edits.ts';

import { planQueue } from '../core/production-queue.ts';

import { join } from 'node:path';

import type {
  CatalogAsset,
  IssueReportExport,
  LingjuProjectSummary,
  PlanOptions,
  ProjectPlan,
  ShotPlan,
  StudioHomeSnapshot,
  StudioViewSnapshot,
  VideoModelSpec
} from '../shared/types.ts';
import { assertCondition, JiangxuError } from '../shared/errors.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { planRevision } from '../core/plan-revision.ts';

import { parseEpisodeSelection } from '../shared/episodes.ts';
import { assertPathInsideWorkspace, buildProjectPlan, listWorkspaceScripts } from '../core/planner.ts';

import { buildIssueReport } from '../core/issue-report.ts';
import { suggestions } from '../client/director-model.ts';

export class PlanningService {
  private readonly core: StudioCore;

  constructor(core: StudioCore) {
    this.core = core;
  }

  /** Landing page data for a fresh conversation: never loads or selects a workspace. */
  async getHome(_sessionId: string): Promise<StudioHomeSnapshot> {
    const { connection, client } = await this.core.buildClient({});
    let models: VideoModelSpec[] = [];
    if (client && connection.status === 'connected') {
      try {
        models = await this.core.getModelPool(client, connection);
      } catch {
        models = [];
      }
    }
    const registry = await this.core.templates();
    return {
      planningVersion: 2,
      connection,
      templates: registry.list().map((t) => ({
        id: t.id,
        name: t.name,
        version: t.version,
        aspectRatio: t.aspectRatio,
        description: t.description,
        body: t.body
      })),
      models: models.map((m) => ({
        modelCode: m.modelCode,
        name: m.name,
        minDuration: m.duration.min,
        maxDuration: m.duration.max,
        maxImages: m.referenceImages.maxFiles,
        resolutions: (m.formConfig.find((f) => /^resolution$/i.test(f.field))?.options ?? []).map((o) =>
          String(o.value)
        ),
        aspectRatios: (m.formConfig.find((f) => /^(aspect_ratio|ratio|video_size)$/i.test(f.field))?.options ?? []).map(
          (o) => String(o.value)
        ),
        supportsSound: m.formConfig.some((f) => /^(sound|generate_audio|audio)$/i.test(f.field)),
        requiresLingmengBinding: /^lingmeng-(?:v-)?mv-/i.test(m.modelCode)
      })),
      recent: await this.core.recentProjects(connection),
      restored: await this.core.recoveredWorkspaces(connection)
    };
  }

  async getView(sessionId: string, workspaceDirOverride?: string): Promise<StudioViewSnapshot> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, workspaceDirOverride);
    const repo = await this.core.repositoryFor(workspaceRoot);
    const stored = await this.core.ownedState(repo, workspaceRoot);
    const { connection, client, ownerScope } = await this.core.buildClient({});

    let models: VideoModelSpec[] = [];
    const selectedProject: LingjuProjectSummary | undefined = stored.selectedProject ?? stored.plan?.selectedProject;
    let dedicatedSnippetName: string | undefined;

    if (client && connection.status === 'connected') {
      try {
        models = await this.core.getModelPool(client, connection);
      } catch {
        models = [];
      }
      if (selectedProject) {
        const scope = this.core.ownerScopeFor(connection, selectedProject.id);
        if (stored.plan?.ownerScope === scope) {
          dedicatedSnippetName = `匠序自动制作-${scope.slice(0, 12)}`;
        }
      }
    }

    const scripts = await listWorkspaceScripts(workspaceRoot).catch(() => []);
    const registry = await this.core.templates();
    const jobs = selectedProject
      ? repo.listJobsByOwner(this.core.ownerScopeFor(connection, selectedProject.id))
      : repo.listJobsByOwner(ownerScope);

    const plan = stored.plan;
    if (plan?.selectedProject)
      assertCondition(
        plan.ownerScope === this.core.ownerScopeFor(connection, plan.selectedProject.id),
        'SCOPE_CHANGED',
        '载入期间账号已切换，请重新打开工程'
      );
    return {
      planningVersion: 2,
      workspaceRoot: plan?.workspaceRoot ?? workspaceRoot,
      connection,
      selectedProject: plan?.selectedProject ?? selectedProject,
      dedicatedSnippetName,
      scripts,
      models: models.map((m) => ({
        modelCode: m.modelCode,
        name: m.name,
        minDuration: m.duration.min,
        maxDuration: m.duration.max,
        maxImages: m.referenceImages.maxFiles,
        resolutions: (m.formConfig.find((f) => /^resolution$/i.test(f.field))?.options ?? []).map((o) =>
          String(o.value)
        ),
        aspectRatios: (m.formConfig.find((f) => /^(aspect_ratio|ratio|video_size)$/i.test(f.field))?.options ?? []).map(
          (o) => String(o.value)
        ),
        supportsSound: m.formConfig.some((f) => /^(sound|generate_audio|audio)$/i.test(f.field)),
        requiresLingmengBinding: /^lingmeng-(?:v-)?mv-/i.test(m.modelCode)
      })),
      templates: registry.list().map((t) => ({
        id: t.id,
        name: t.name,
        version: t.version,
        aspectRatio: t.aspectRatio,
        description: t.description,
        body: t.body
      })),
      options: stored.options,
      plan,
      jobs,
      recent: plan ? [] : await this.core.recentProjects(connection),
      restored: await this.core.recoveredWorkspaces(connection)
    };
  }

  async ensureOutputDir(
    sessionId: string,
    args: { dir?: string; workspaceDir?: string } = {}
  ): Promise<{ relativeDir: string; absolutePath: string; revision?: string }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const rel = this.core.normalizeOutputDir(workspaceRoot, args.dir);
      const absolutePath = join(workspaceRoot, rel);
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      await mkdir(absolutePath, { recursive: true });
      const options = { ...(stored.options as PlanOptions), outputDir: rel };
      const plan =
        stored.plan && rel !== stored.options.outputDir
          ? { ...stored.plan, revision: planRevision(stored.plan, options) }
          : stored.plan;
      await repo.saveWorkspaceState({ options, plan });
      if (plan?.revision !== stored.plan?.revision) this.core.quotesBySession.delete(sessionId);
      this.core.say(workspaceRoot, `成片/尾帧存储文件夹：${rel}`);
      return { relativeDir: rel, absolutePath, revision: plan?.revision };
    });
  }

  async listProjects(sessionId: string, name = '', workspaceDir?: string): Promise<LingjuProjectSummary[]> {
    await this.core.resolveWorkspaceRoot(sessionId, workspaceDir);
    const { client, connection } = await this.core.buildClient({ requireAuth: true });
    if (!client || connection.status !== 'connected') {
      throw new JiangxuError('LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
    }
    return client.listAllManualProjects(name);
  }

  async refreshModels(sessionId: string, workspaceDir?: string): Promise<VideoModelSpec[]> {
    await this.core.resolveWorkspaceRoot(sessionId, workspaceDir);
    const { client, connection } = await this.core.buildClient({ requireAuth: true });
    if (!client || connection.status !== 'connected') {
      throw new JiangxuError('LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
    }
    return this.core.getModelPool(client, connection, true);
  }

  async selectProject(
    sessionId: string,
    args: { projectId: number; workspaceDir?: string; replaceRevision?: string }
  ): Promise<{ selectedProject: LingjuProjectSummary }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    assertCondition(
      Number.isSafeInteger(args.projectId) && args.projectId > 0,
      'INVALID_INPUT',
      '请选择有效的灵矩手动抽项目'
    );
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      const { client, connection } = await this.core.buildClient({ requireAuth: true });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const projects = await client!.listAllManualProjects();
      const found = projects.find((p) => p.id === args.projectId);
      assertCondition(Boolean(found), 'INVALID_INPUT', `当前账号下未找到手动抽项目 #${args.projectId}`);
      const selectedProject = found!;
      if (stored.plan && stored.plan.selectedProject?.id !== selectedProject.id) {
        assertCondition(
          args.replaceRevision === stored.plan.revision,
          'REVISION_CONFLICT',
          '切换项目会重置编排，请读取最新稿并确认。'
        );
        assertCondition(
          !stored.plan.selectedProject ||
            stored.plan.ownerScope === this.core.ownerScopeFor(connection, stored.plan.selectedProject.id),
          'SCOPE_CHANGED',
          '当前账号与原项目不一致，请另选目录。'
        );
        assertCondition(
          !(await this.core.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)),
          'REVISION_CONFLICT',
          '迁移工程未核对，请先刷新图库或选择其他目录'
        );
      }
      const plan = stored.plan && stored.plan.selectedProject?.id === selectedProject.id ? stored.plan : null;
      await repo.saveWorkspaceState({
        options: stored.selectedProject && stored.selectedProject.id !== selectedProject.id ? {} : stored.options,
        plan,
        selectedProject
      });
      return { selectedProject };
    });
  }

  async refreshAssets(
    sessionId: string,
    args: {
      workspaceDir?: string;
      revision?: string;
      acknowledgeRestore?: boolean;
      previewOnly?: boolean;
      expectedProposal?: string;
    } = {}
  ): Promise<{ plan: ProjectPlan | null; cloudAssetCount: number; notes: string[] }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      const { client, connection } = await this.core.buildClient({ requireAuth: true });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const projectId = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
      assertCondition(projectId, 'INVALID_INPUT', '请先绑定灵矩项目');
      assertCondition(
        !args.revision || stored.plan?.revision === args.revision,
        'REVISION_CONFLICT',
        '其他窗口已更新计划，请先读取最新稿'
      );
      assertCondition(
        !stored.plan || stored.plan.ownerScope === this.core.ownerScopeFor(connection, projectId),
        'SCOPE_CHANGED',
        '已切换账号或项目，不能覆盖旧编排'
      );
      const restore =
        stored.plan && (await this.core.pendingRestore(workspaceRoot, stored.plan, stored.options, connection));
      if (restore)
        assertCondition(
          (args.previewOnly === true || args.acknowledgeRestore === true) && args.revision === stored.plan?.revision,
          'REVISION_CONFLICT',
          '迁移快照需在面板明确确认刷新，不能自动覆盖'
        );
      if (stored.plan && args.previewOnly !== true)
        assertCondition(
          args.expectedProposal && args.revision === stored.plan.revision,
          'REVISION_CONFLICT',
          '请先预览最新图库与编排，确认后再采用'
        );
      const storedProject = stored.selectedProject ?? stored.plan?.selectedProject;
      let selectedProject = storedProject?.id === projectId ? storedProject : undefined;
      if (!selectedProject) {
        const projects = await client!.listAllManualProjects();
        selectedProject = projects.find((p) => p.id === projectId) ?? storedProject;
      }
      const modelPool = await this.core.getModelPool(client!, connection);
      const lib = await client!.listProjectAssets(projectId!);
      let plan = stored.plan;
      if (stored.plan) {
        assertCondition(
          !lib.notes.some((note) => note.includes('未读全')),
          'PLATFORM_API_ERROR',
          '图库没有读取完整，已保留原编排'
        );
        const registry = await this.core.templates();
        const options = { ...stored.options } as PlanOptions;
        if (restore)
          options.catalogReview = {
            ownerScope: stored.plan.ownerScope,
            scriptDigest: stored.plan.sourceDigest,
            originalRevision: restore.restoredRevision
          };
        plan = await buildProjectPlan({
          workspaceRoot,
          ownerScope: stored.plan.ownerScope,
          options,
          selectedProject,
          cloudAssets: lib.items,
          cloudSyncNotes: lib.notes,
          modelPool,
          templates: registry,
          tailFrames: repo.getTailFramesMap()
        });
        assertCondition(
          plan.sourceDigest === stored.plan.sourceDigest,
          'REVISION_CONFLICT',
          '剧本已变化，未覆盖历史编排，请先单独核对剧本'
        );
        if (args.previewOnly === true) return { plan, cloudAssetCount: lib.items.length, notes: lib.notes };
        if (args.expectedProposal !== undefined)
          assertCondition(
            args.expectedProposal === plan.revision && args.revision === stored.plan.revision,
            'REVISION_CONFLICT',
            '图库或编排已变化，未覆盖原计划，请重新预览'
          );
        const original = await readFile(await assertPathInsideWorkspace(workspaceRoot, plan.scriptName));
        assertCondition(sha256Hex(original) === plan.sourceDigest, 'REVISION_CONFLICT', '剧本已变化，请重新核对');
        await repo.archiveScript(workspaceRoot, plan.ownerScope, plan.scriptName, original, plan.selectedProject);
        await repo.saveWorkspaceState({ options, plan });
        this.core.quotesBySession.delete(sessionId);
      } else {
        if (args.previewOnly !== true)
          await repo.saveWorkspaceState({ options: stored.options, plan: null, selectedProject });
      }
      this.core.say(workspaceRoot, `已重新读取云端资产 ${lib.items.length} 张`);
      return { plan: plan ?? null, cloudAssetCount: lib.items.length, notes: lib.notes };
    });
  }

  async buildPlan(
    sessionId: string,
    args: {
      script: string;
      previewOnly?: boolean;
      expectedRevision?: string | null;
      expectedProposal?: string;
      mode?: 'workbench' | 'flexible';
      templateId?: string;
      episodeSelection?: number[] | string;
      allowMissingAssets?: boolean;
      outputDir?: string;
      snippetStrategy?: 'episode' | 'dedicated';
      modelCode?: string;
      aspectRatio?: string;
      resolution?: string;
      sound?: 'on' | 'off';
      maxSeconds?: number;
      customStyle?: string;
      projectId?: number;
      workspaceDir?: string;
    }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);

      if (stored.plan && args.previewOnly !== true)
        assertCondition(
          typeof args.expectedProposal === 'string' && args.expectedRevision === stored.plan.revision,
          'REVISION_CONFLICT',
          '已有编排，请先预览并核对两个版本，原稿未覆盖'
        );
      if (args.expectedRevision !== undefined)
        assertCondition(
          (stored.plan?.revision ?? null) === args.expectedRevision,
          'REVISION_CONFLICT',
          '其他窗口已更新编排，请重读后再预览'
        );
      if (stored.plan?.selectedProject) {
        const connection = await this.core.authBridge.connectionState();
        assertCondition(
          connection.status === 'connected' &&
            stored.plan.ownerScope === this.core.ownerScopeFor(connection, stored.plan.selectedProject.id),
          'SCOPE_CHANGED',
          '当前账号与已绑定工程不一致，已保留原计划'
        );
        assertCondition(
          !(await this.core.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)),
          'REVISION_CONFLICT',
          '请先通过刷新图库并重排确认迁移工程'
        );
      }
      const mode: 'workbench' | 'flexible' = args.mode ?? stored.options.mode ?? 'workbench';
      const templateId = args.templateId ?? stored.options.templateId ?? this.core.cfg.defaultTemplateId;
      const episodeSelection = parseEpisodeSelection(
        args.episodeSelection !== undefined ? args.episodeSelection : stored.options.episodeSelection
      );

      const options: PlanOptions = {
        script: args.script,
        mode,
        templateId,
        episodeSelection,
        allowMissingAssets: args.allowMissingAssets ?? stored.options.allowMissingAssets ?? false,
        outputDir: this.core.normalizeOutputDir(workspaceRoot, args.outputDir ?? stored.options.outputDir),
        snippetStrategy: args.snippetStrategy ?? stored.options.snippetStrategy ?? 'episode',
        modelCode: args.modelCode === '' ? undefined : (args.modelCode ?? stored.options.modelCode),
        aspectRatio: args.aspectRatio ?? stored.options.aspectRatio ?? this.core.cfg.defaultAspectRatio,
        resolution: args.resolution ?? stored.options.resolution ?? this.core.cfg.defaultResolution,
        sound: args.sound ?? stored.options.sound ?? 'on',
        maxSeconds: args.maxSeconds ?? stored.options.maxSeconds ?? this.core.cfg.defaultMaxSeconds,
        customStyle: args.customStyle ?? stored.options.customStyle,
        bindings: stored.options.script === args.script ? stored.options.bindings : undefined,
        extras: stored.options.script === args.script ? stored.options.extras : undefined,
        blockingPlates: stored.options.script === args.script ? stored.options.blockingPlates : undefined,
        catalogReview: stored.options.script === args.script ? stored.options.catalogReview : undefined,
        edits: stored.options.script === args.script ? stored.options.edits : undefined
      };

      const { client, connection } = await this.core.buildClient({});
      let selectedProject: LingjuProjectSummary | undefined;
      let cloudAssets: CatalogAsset[] = [];
      let cloudSyncNotes: string[] = [];
      let ownerScope = stored.plan?.ownerScope ?? 'local';
      let modelPool: VideoModelSpec[] = [];

      if (client && connection.status === 'connected') {
        const targetId = args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
        const storedProject = stored.selectedProject ?? stored.plan?.selectedProject;
        if (targetId && storedProject?.id === targetId) {
          selectedProject = storedProject;
        } else if (targetId) {
          const projects = await client.listAllManualProjects();
          selectedProject = projects.find((p) => p.id === targetId);
        }

        modelPool = await this.core.getModelPool(client, connection);

        if (selectedProject) {
          const scope = this.core.ownerScopeFor(connection, selectedProject.id);
          ownerScope = scope;
          this.core.say(workspaceRoot, '正在同步灵矩项目的角色、场景、物品和参考图');
          try {
            const lib = await client.listProjectAssets(selectedProject.id);
            cloudAssets = lib.items;
            cloudSyncNotes = lib.notes;
          } catch (err) {
            cloudSyncNotes = [`云端图库同步部分失败：${err instanceof Error ? err.message : String(err)}`];
          }
        }
      }

      if (stored.plan?.selectedProject) {
        assertCondition(
          selectedProject &&
            selectedProject.id === stored.plan.selectedProject.id &&
            ownerScope === stored.plan.ownerScope,
          'SCOPE_CHANGED',
          '当前项目或连接已变化，原计划未覆盖'
        );
        assertCondition(
          !cloudSyncNotes.some((n) => /未读全|同步部分失败/.test(n)),
          'PLATFORM_API_ERROR',
          '在线图库读取不完整，已保留原计划'
        );
      }
      if (args.projectId !== undefined)
        assertCondition(selectedProject?.id === args.projectId, 'SCOPE_CHANGED', '未能核实目标项目');
      const registry = await this.core.templates();
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope,
        options,
        selectedProject,
        cloudAssets,
        cloudSyncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });

      if (args.previewOnly === true) return plan;
      if (args.expectedProposal !== undefined)
        assertCondition(
          args.expectedProposal === plan.revision && args.expectedRevision !== undefined,
          'REVISION_CONFLICT',
          '资产、设置或剧本已变化，请重新预览'
        );
      const original = await readFile(await assertPathInsideWorkspace(workspaceRoot, plan.scriptName));
      assertCondition(sha256Hex(original) === plan.sourceDigest, 'REVISION_CONFLICT', '原剧本已变化，未保存本次计划');
      await repo.archiveScript(workspaceRoot, plan.ownerScope, plan.scriptName, original, plan.selectedProject);
      await repo.saveWorkspaceState({ options, plan });
      this.core.quotesBySession.delete(sessionId);
      this.core.say(workspaceRoot, `编排完成：共 ${plan.shots.length} 段`);
      return plan;
    });
  }

  async bindReference(
    sessionId: string,
    args: {
      revision: string;
      shotId: string;
      slotKey: string;
      refKey: string;
      scope?: 'shot' | 'scene' | 'episode' | 'all';
      workspaceDir?: string;
    }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const shot = stored.plan.shots.find((s) => s.id === args.shotId);
      assertCondition(shot, 'INVALID_INPUT', `找不到镜头段：${args.shotId}`);
      const targetSlot = shot.references.find((r) => r.slotKey === args.slotKey && !r.locked);
      assertCondition(targetSlot, 'INVALID_INPUT', `该参考槽位不可手动绑定：${args.slotKey}`);
      if (args.refKey) {
        const catalogAsset = stored.plan.assetsCatalog.find((a) => a.refKey === args.refKey);
        const allowedByKind =
          Boolean(catalogAsset) &&
          (catalogAsset!.kind === targetSlot.kind ||
            (catalogAsset!.source === 'local' && catalogAsset!.kind === 'reference'));
        assertCondition(
          targetSlot.choices.includes(args.refKey) || allowedByKind,
          'INVALID_INPUT',
          `所选图片不属于该槽位候选：${args.refKey}`
        );
      }
      const bindings: Record<string, Record<string, string>> = {
        ...(stored.options.bindings ?? {}),
        [args.shotId]: {
          ...(stored.options.bindings?.[args.shotId] ?? {}),
          [args.slotKey]: args.refKey
        }
      };
      const scope = args.scope ?? 'shot';
      assertCondition(['shot', 'scene', 'episode', 'all'].includes(scope), 'INVALID_INPUT', '请选择有效的配图范围');
      for (const otherShot of stored.plan.shots) {
        if (scope === 'shot' || otherShot.id === shot.id) continue;
        if (scope !== 'all' && otherShot.episode !== shot.episode) continue;
        if (scope === 'scene' && otherShot.scene !== shot.scene) continue;
        if (targetSlot.kind === 'scene' && otherShot.timeOfDay !== shot.timeOfDay) continue;
        const hasSlot = otherShot.references.some(
          (r) => r.kind === targetSlot.kind && r.slotKey === args.slotKey && !r.locked
        );
        if (!hasSlot) continue;
        bindings[otherShot.id] = {
          ...(bindings[otherShot.id] ?? stored.options.bindings?.[otherShot.id] ?? {}),
          [args.slotKey]: args.refKey
        };
      }
      const options: PlanOptions = { ...(stored.options as PlanOptions), bindings };

      // Reuse selectedProject/assets catalog from stored plan without requiring network if offline
      const registry = await this.core.templates();
      let modelPool: VideoModelSpec[] = [];
      const { client, connection } = await this.core.buildClient({});
      if (client && connection.status === 'connected') {
        try {
          modelPool = await this.core.getModelPool(client, connection);
        } catch {
          modelPool = [];
        }
      }
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope: stored.plan.ownerScope,
        options,
        selectedProject: stored.plan.selectedProject,
        cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        localAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'local'),
        cloudSyncNotes: stored.plan.syncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });
      assertCondition(
        plan.sourceDigest === stored.plan.sourceDigest,
        'REVISION_CONFLICT',
        '剧本已改变，请先预览新版编排'
      );
      await repo.saveWorkspaceState({ options, plan });
      return plan;
    });
  }

  /**
   * Fill only blocked (missing/ambiguous) slots whose recommendation is unique.
   * Never replaces an existing manual binding, locked slot or completed shot.
   * Default scope is the current scene; scene images still respect time of day.
   */
  async autoFillBlocked(
    sessionId: string,
    args: { revision: string; scope?: 'shot' | 'scene'; workspaceDir?: string }
  ): Promise<{ plan: ProjectPlan; filled: string[]; skipped: number }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const scope = args.scope ?? 'scene';
      assertCondition(['shot', 'scene'].includes(scope), 'INVALID_INPUT', '自动补齐只支持当前段或同场次');
      const catalog = stored.plan.assetsCatalog;
      const bindings: Record<string, Record<string, string>> = { ...(stored.options.bindings ?? {}) };
      const completed = new Set(
        repo
          .listJobsByOwner(stored.plan.ownerScope)
          .filter((job) => job.status === 'succeeded')
          .map((job) => `${job.shotId}|${job.lineage}`)
      );
      const assigned = new Set<string>();
      const filled: string[] = [];
      let skipped = 0;
      const blocked = (ref: ShotPlan['references'][number]) =>
        ref.confidence === 'missing' || ref.confidence === 'ambiguous';
      const manual = (shotId: string, slotKey: string) => Boolean(bindings[shotId]?.[slotKey]);
      const assign = (shot: ShotPlan, ref: ShotPlan['references'][number], refKey: string) => {
        if (assigned.has(`${shot.id}|${ref.slotKey}`)) return;
        assigned.add(`${shot.id}|${ref.slotKey}`);
        bindings[shot.id] = { ...(bindings[shot.id] ?? {}), [ref.slotKey]: refKey };
        const asset = catalog.find((item) => item.refKey === refKey);
        filled.push(`${shot.id} ${ref.slotKey} → ${asset?.label ?? refKey}`);
      };
      for (const shot of stored.plan.shots) {
        if (completed.has(`${shot.id}|${shot.lineage}`)) continue;
        for (const ref of shot.references) {
          if (ref.locked || !blocked(ref)) continue;
          if (manual(shot.id, ref.slotKey)) {
            skipped++;
            continue;
          }
          const candidates = suggestions(shot, ref, catalog);
          if (candidates.length !== 1) {
            skipped++;
            continue;
          }
          const candidate = candidates[0]!;
          assign(shot, ref, candidate.refKey);
          if (scope === 'shot') continue;
          for (const other of stored.plan.shots) {
            if (other.id === shot.id || other.scene !== shot.scene) continue;
            if (completed.has(`${other.id}|${other.lineage}`)) continue;
            if (ref.kind === 'scene' && other.timeOfDay !== shot.timeOfDay) continue;
            const target = other.references.find(
              (item) => item.slotKey === ref.slotKey && item.kind === ref.kind && !item.locked
            );
            if (!target || !blocked(target) || manual(other.id, target.slotKey)) continue;
            const choices = suggestions(other, target, catalog);
            if (choices.some((item) => item.refKey === candidate.refKey)) assign(other, target, candidate.refKey);
          }
        }
      }
      if (!filled.length) return { plan: stored.plan, filled, skipped };
      const options: PlanOptions = { ...(stored.options as PlanOptions), bindings };
      const registry = await this.core.templates();
      let modelPool: VideoModelSpec[] = [];
      const { client, connection } = await this.core.buildClient({});
      if (client && connection.status === 'connected') {
        try {
          modelPool = await this.core.getModelPool(client, connection);
        } catch {
          modelPool = [];
        }
      }
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope: stored.plan.ownerScope,
        options,
        selectedProject: stored.plan.selectedProject,
        cloudAssets: stored.plan.assetsCatalog.filter((asset) => asset.source === 'cloud'),
        localAssets: stored.plan.assetsCatalog.filter((asset) => asset.source === 'local'),
        cloudSyncNotes: stored.plan.syncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });
      assertCondition(
        plan.sourceDigest === stored.plan.sourceDigest,
        'REVISION_CONFLICT',
        '剧本已改变，请先预览新版编排'
      );
      await repo.saveWorkspaceState({ options, plan });
      return { plan, filled, skipped };
    });
  }

  async addExtraReference(
    sessionId: string,
    args: { revision: string; shotId: string; refKey: string; workspaceDir?: string }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const shot = stored.plan.shots.find((s) => s.id === args.shotId);
      assertCondition(shot, 'INVALID_INPUT', `找不到镜头段：${args.shotId}`);
      const catalogKeys = new Set(stored.plan.assetsCatalog.map((a) => a.refKey));
      assertCondition(catalogKeys.has(args.refKey), 'INVALID_INPUT', `参考图不存在：${args.refKey}`);
      const currentExtras = stored.options.extras?.[args.shotId] ?? [];
      const nextExtras = [...new Set([...currentExtras, args.refKey])];
      const options: PlanOptions = {
        ...(stored.options as PlanOptions),
        extras: {
          ...(stored.options.extras ?? {}),
          [args.shotId]: nextExtras
        }
      };
      const registry = await this.core.templates();
      let modelPool: VideoModelSpec[] = [];
      const { client, connection } = await this.core.buildClient({});
      if (client && connection.status === 'connected') {
        try {
          modelPool = await this.core.getModelPool(client, connection);
        } catch {
          modelPool = [];
        }
      }
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope: stored.plan.ownerScope,
        options,
        selectedProject: stored.plan.selectedProject,
        cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        localAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'local'),
        cloudSyncNotes: stored.plan.syncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });
      assertCondition(
        plan.sourceDigest === stored.plan.sourceDigest,
        'REVISION_CONFLICT',
        '剧本已改变，请先预览新版编排'
      );
      await repo.saveWorkspaceState({ options, plan });
      return plan;
    });
  }

  async removeExtraReference(
    sessionId: string,
    args: { revision: string; shotId: string; refKey: string; workspaceDir?: string }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const currentExtras = stored.options.extras?.[args.shotId] ?? [];
      const options: PlanOptions = {
        ...(stored.options as PlanOptions),
        extras: {
          ...(stored.options.extras ?? {}),
          [args.shotId]: currentExtras.filter((k) => k !== args.refKey)
        }
      };
      const registry = await this.core.templates();
      let modelPool: VideoModelSpec[] = [];
      const { client, connection } = await this.core.buildClient({});
      if (client && connection.status === 'connected') {
        try {
          modelPool = await this.core.getModelPool(client, connection);
        } catch {
          modelPool = [];
        }
      }
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope: stored.plan.ownerScope,
        options,
        selectedProject: stored.plan.selectedProject,
        cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        localAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'local'),
        cloudSyncNotes: stored.plan.syncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });
      assertCondition(
        plan.sourceDigest === stored.plan.sourceDigest,
        'REVISION_CONFLICT',
        '剧本已改变，请先预览新版编排'
      );
      await repo.saveWorkspaceState({ options, plan });
      return plan;
    });
  }

  async updateDirection(
    sessionId: string,
    args: {
      revision: string;
      shotId: string;
      direction: string;
      prefix?: string;
      source?: string;
      workspaceDir?: string;
    }
  ): Promise<ProjectPlan> {
    return this.saveEdits(sessionId, args, [{ ...args, id: args.shotId }], false);
  }

  private async saveEdits(
    sessionId: string,
    args: { workspaceDir?: string; revision: string },
    rows: Parameters<typeof applyDirectionEdits>[2],
    ai: boolean
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const stored = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const state = applyDirectionEdits(stored.plan, stored.options as PlanOptions, rows, ai);
      await repo.saveWorkspaceState(state);
      this.core.quotesBySession.delete(sessionId);
      return state.plan;
    });
  }

  async readShots(
    sessionId: string,
    args: { offset?: number; limit?: number; shotIds?: string[]; workspaceDir?: string }
  ): Promise<{
    revision: string;
    total: number;
    offset: number;
    rows: Array<
      Pick<ShotPlan, 'id' | 'episode' | 'segmentNo' | 'source' | 'direction' | 'prefix' | 'issues' | 'duration'>
    >;
  }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const stored = await this.core.ownedState(await this.core.repositoryFor(workspaceRoot), workspaceRoot);
    assertCondition(stored.plan, 'INVALID_INPUT', '当前工作区尚未生成编排，请先执行 jiangxu_plan');
    const offset = Math.max(0, args.offset ?? 0);
    const limit = Math.max(1, Math.min(10, args.limit ?? 8));
    const ids = args.shotIds && new Set(args.shotIds);
    const rows = ids ? stored.plan.shots.filter((s) => ids.has(s.id)) : stored.plan.shots;
    assertCondition(
      !ids || (ids.size > 0 && rows.length === ids.size),
      'INVALID_INPUT',
      '指定的精修镜头不存在，请读取最新稿'
    );
    return {
      revision: stored.plan.revision,
      total: rows.length,
      offset,
      rows: rows.slice(offset, offset + limit).map((s) => ({
        id: s.id,
        duration: s.duration,
        episode: s.episode,
        segmentNo: s.segmentNo,
        source: s.source,
        direction: s.direction,
        prefix: s.prefix,
        issues: s.issues
      }))
    };
  }

  async directShots(
    sessionId: string,
    args: { revision: string; rows: Array<{ id: string; direction: string }>; workspaceDir?: string }
  ): Promise<{ revision: string; saved: string[] }> {
    const plan = await this.saveEdits(sessionId, args, args.rows, true);
    return { revision: plan.revision, saved: args.rows.map((r) => r.id) };
  }

  async readAutoRunLog(sessionId: string, args: { workspaceDir?: string; limit?: number } = {}) {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const repo = await this.core.repositoryFor(workspaceRoot);
    const limit = Math.min(200, Math.max(1, Math.floor(args.limit ?? 50)));
    return (await repo.readAutoLog()).slice(-limit);
  }

  async exportIssueReport(sessionId: string, args: { workspaceDir?: string } = {}): Promise<IssueReportExport> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const stored = await this.core.ownedState(await this.core.repositoryFor(workspaceRoot), workspaceRoot);
    assertCondition(stored.plan, 'INVALID_INPUT', '当前工作区尚未生成编排，请先执行“生成分镜与站位”');
    const report = buildIssueReport(stored.plan, workspaceRoot);
    const dir = join(workspaceRoot, '匠序', '问题清单');
    await mkdir(dir, { recursive: true });
    const base = `问题清单-${stored.plan.revision.slice(0, 12)}`;
    const markdownPath = join(dir, `${base}.md`);
    const jsonPath = join(dir, `${base}.json`);
    await writeFile(markdownPath, report.markdown, 'utf8');
    await writeFile(jsonPath, JSON.stringify(report.data, null, 2), 'utf8');
    return {
      markdownPath,
      jsonPath,
      relativeMarkdownPath: `匠序/问题清单/${base}.md`,
      totalShots: report.data.summary.totalShots,
      blockingShots: report.data.summary.blockingShots,
      warningShots: report.data.summary.warningShots,
      generatedAt: report.generatedAt
    };
  }

  async setBlockingPlate(
    sessionId: string,
    args: { workspaceDir?: string; revision: string; shotId: string; action: 'render' | 'remove' },
    signal?: AbortSignal
  ) {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(workspaceRoot, async () => {
      const repo = await this.core.repositoryFor(workspaceRoot);
      const { plan, options } = await this.core.ownedState(repo, workspaceRoot);
      assertCondition(plan && plan.revision === args.revision, 'REVISION_CONFLICT', '请先读取最新稿');
      const shot = plan.shots.find((s) => s.id === args.shotId);
      assertCondition(
        shot && ['render', 'remove'].includes(args.action),
        'INVALID_INPUT',
        '请选择有效的白模操作及镜头'
      );
      assertCondition(
        sha256Hex(await readFile(await assertPathInsideWorkspace(workspaceRoot, plan.scriptName))) ===
          plan.sourceDigest,
        'REVISION_CONFLICT',
        '剧本已变化，请重新编排后操作'
      );
      const blockingPlates = { ...options.blockingPlates };
      if (args.action === 'remove') delete blockingPlates[shot.id];
      else {
        const file = await renderBlockingPlate(workspaceRoot, shot, plan.colors, { signal });
        blockingPlates[shot.id] = { ...file, layoutDigest: sha256Hex([shot.positions, plan.colors]) };
      }
      const updated = { ...options, blockingPlates } as PlanOptions;
      const { client, connection } = await this.core.buildClient({ signal });
      assertCondition(
        !plan.selectedProject ||
          (client && this.core.ownerScopeFor(connection, plan.selectedProject.id) === plan.ownerScope),
        'SCOPE_CHANGED',
        '账号或项目已变化，请重新核对'
      );
      const next = await buildProjectPlan({
        workspaceRoot,
        ownerScope: plan.ownerScope,
        options: updated,
        templates: await this.core.templates(),
        modelPool: client ? await this.core.getModelPool(client, connection) : [],
        selectedProject: plan.selectedProject,
        cloudAssets: plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        localAssets: plan.assetsCatalog.filter((a) => a.source === 'local'),
        cloudSyncNotes: plan.syncNotes,
        tailFrames: repo.getTailFramesMap()
      });
      const target = next.shots.find((s) => s.id === shot.id);
      assertCondition(
        target &&
          next.sourceDigest === plan.sourceDigest &&
          next.planKey === plan.planKey &&
          target.beats.map((b) => b.text).join('\n') === shot.beats.map((b) => b.text).join('\n'),
        'REVISION_CONFLICT',
        '剧本或切段已变化，请重新编排后操作'
      );
      await repo.saveWorkspaceState({ options: updated, plan: next });
      this.core.quotesBySession.delete(sessionId);
      return {
        revision: next.revision,
        shotId: target.id,
        localPath: blockingPlates[shot.id]?.relativePath,
        issues: target.issues
      };
    });
  }

  async queuePreview(
    sessionId: string,
    args: { workspaceDir?: string; limit?: number; shotIds?: string[]; offset?: number }
  ) {
    const view = await this.getView(sessionId, args.workspaceDir);
    assertCondition(view.plan, 'INVALID_INPUT', '请先载入工程并编排');
    const { plan, jobs } = view;
    assertCondition(
      plan.selectedProject &&
        view.connection.status === 'connected' &&
        plan.ownerScope === this.core.ownerScopeFor(view.connection, plan.selectedProject.id),
      'SCOPE_CHANGED',
      '请先核对账号和项目'
    );
    const restored = await this.core.pendingRestore(view.workspaceRoot, plan, view.options, view.connection);
    const q = planQueue(plan, jobs, { ids: args.shotIds ?? plan.shots.map((s) => s.id), limit: args.limit ?? 3 });
    const start = Math.max(0, args.offset ?? 0);
    return {
      projectId: plan.selectedProject.id,
      revision: q.revision,
      counts: q.counts,
      needsCatalogRefresh: !!restored,
      next: restored ? [] : q.next,
      total: q.rows.length,
      rows: q.rows.slice(start, start + 30),
      offset: start
    };
  }
}
