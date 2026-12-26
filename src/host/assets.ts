// Cloud asset inspection, previews and uploads.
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

export class AssetService {
  private readonly core: StudioCore;

  constructor(core: StudioCore) {
    this.core = core;
  }

  async inspectAssets(
    sessionId: string,
    args: { workspaceDir?: string; online?: boolean; offset?: number; query?: string },
    signal?: AbortSignal
  ) {
    const root = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const { plan, selectedProject } = await this.core.ownedState(await this.core.repositoryFor(root), root);
    const project = selectedProject ?? plan?.selectedProject;
    const local = await scanLocalAssets(root);
    let cloud = plan?.assetsCatalog.filter((a) => a.source === 'cloud') ?? [];
    let notes: string[] = [];
    if (args.online) {
      const { connection, client } = await this.core.buildClient({ requireAuth: true, signal });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请登录灵矩'
      );
      assertCondition(
        project && (!plan || plan.ownerScope === this.core.ownerScopeFor(connection, project.id)),
        'SCOPE_CHANGED',
        '请先核对账号和当前工程项目'
      );
      const library = await client.listProjectAssets(project.id);
      cloud = library.items;
      notes = library.notes;
    }
    const count = (assets: CatalogAsset[]) =>
      Object.fromEntries(
        ['character', 'scene', 'item', 'reference'].map((kind) => [kind, assets.filter((a) => a.kind === kind).length])
      );
    const key = (kind: string, id: string) => `${kind}:${id}`;
    const current = new Map(cloud.map((a) => [key(a.kind, a.id), a]));
    const changed = (plan?.assetsCatalog ?? []).filter(
      (a) => a.source === 'cloud' && current.get(key(a.kind, a.id))?.url !== a.url
    );
    const query = String(args.query ?? '')
      .trim()
      .toLowerCase();
    const hits = [...local, ...cloud].filter((a) => !query || `${a.label} ${a.baseName}`.toLowerCase().includes(query));
    const start = Math.max(0, args.offset ?? 0);
    return {
      projectId: project?.id,
      revision: plan?.revision,
      online: Boolean(args.online),
      local: count(local),
      cloud: count(cloud),
      staleCloudCount: changed.length,
      notes,
      total: hits.length,
      offset: start,
      items: hits.slice(start, start + 25).map(({ kind, source, label, refKey }) => ({ kind, source, label, refKey }))
    };
  }

  async previewLocalImage(
    sessionId: string,
    args: { localPath: string; workspaceDir?: string }
  ): Promise<{ dataUri: string }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const { plan } = await this.core.ownedState(await this.core.repositoryFor(workspaceRoot), workspaceRoot);
    const ref =
      plan?.shots.flatMap((s) => s.references).find((r) => r.localPath && r.localPath === args.localPath) ??
      plan?.assetsCatalog.find((a) => a.source === 'local' && a.localPath === args.localPath && a.digest);
    assertCondition(
      ref && /\.(png|jpe?g|webp)$/i.test(args.localPath),
      'INVALID_INPUT',
      '只可预览当前编排已绑定或已纳入本地图库的参考图'
    );
    const abs = await assertPathInsideWorkspace(workspaceRoot, args.localPath);
    const info = await stat(abs);
    assertCondition(info.isFile() && info.size <= 25 * 1024 * 1024, 'INVALID_INPUT', '图片不可用或超过 25 MiB');
    const bytes = await readFile(abs);
    const media = detectMediaFormat(bytes);
    assertCondition(media.category === 'image', 'INVALID_INPUT', '文件不是可预览的图片');
    assertCondition(!ref.digest || sha256Hex(bytes) === ref.digest, 'REVISION_CONFLICT', '图片已更改，请重新编排');
    return { dataUri: `data:${media.mime};base64,${bytes.toString('base64')}` };
  }

  async uploadAssetFolder(
    sessionId: string,
    args: {
      folderPath: string;
      projectId?: number;
      defaultKind?: AssetKind;
      skipExisting?: boolean;
      dryRun?: boolean;
      expectedScanDigest?: string;
      verifyListed?: boolean;
      workspaceDir?: string;
    }
  ): Promise<import('../lingju/assets.ts').AssetUploadReport> {
    assertCondition(
      typeof args.folderPath === 'string' && args.folderPath.trim().length > 0,
      'INVALID_INPUT',
      '请提供要扫描上传的本地资产文件夹路径'
    );
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const folderPath = isAbsolute(args.folderPath) ? resolve(args.folderPath) : resolve(workspaceRoot, args.folderPath);

    const repo = await this.core.repositoryFor(workspaceRoot);
    const stored = await this.core.ownedState(repo, workspaceRoot);

    if (args.dryRun) {
      const scan = await scanAssetFolder(folderPath, { defaultKind: args.defaultKind });
      return {
        projectId: args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id ?? 0,
        scanDigest: scanDigest(
          scan,
          args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id ?? 0
        ),
        folderPath: scan.folderPath,
        dryRun: true,
        total: scan.items.length,
        uploaded: 0,
        skipped: 0,
        failed: 0,
        warnings: scan.warnings,
        items: scan.items.map((item) => ({ ...item, status: 'planned' as const }))
      };
    }

    const { client, connection } = await this.core.buildClient({ requireAuth: true });
    assertCondition(
      client && connection.status === 'connected',
      'LOGIN_REQUIRED',
      connection.message || '请先登录灵矩账号'
    );

    let projectId = args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    if (!projectId) {
      const projects = await client!.listAllManualProjects();
      if (projects.length === 1) {
        projectId = projects[0]!.id;
      }
    }
    assertCondition(
      Boolean(projectId && Number.isSafeInteger(projectId) && projectId > 0),
      'INVALID_INPUT',
      '请先在上方项目列表中点击选择一个目标项目，再上传资产'
    );

    const boundProject = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(!boundProject || boundProject === projectId, 'SCOPE_CHANGED', '目标与当前绑定项目不同，已停止上传');
    if (stored.plan?.selectedProject) {
      assertCondition(
        this.core.ownerScopeFor(connection, projectId!) === stored.plan.ownerScope,
        'SCOPE_CHANGED',
        '账号或项目已切换，已停止上传'
      );
      assertCondition(
        !(await this.core.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)),
        'REVISION_CONFLICT',
        '请先刷新并复核迁移图库'
      );
    }
    const uploader = new LingjuUploader(client!, this.core.fetchImpl, this.core.cfg.extraMediaHosts ?? []);
    this.core.say(workspaceRoot, '正在扫描本地资产文件夹并上传至灵矩项目资产库');
    return uploadAssetFolderToLingju({
      client: client!,
      uploader,
      projectId: projectId!,
      folderPath,
      defaultKind: args.defaultKind,
      skipExisting: args.skipExisting,
      expectedScanDigest: args.expectedScanDigest,
      dryRun: false,
      verifyListed: args.verifyListed,
      onProgress: (msg) => this.core.say(workspaceRoot, msg)
    });
  }

  async uploadSingleAsset(
    sessionId: string,
    args: {
      filePath: string;
      kind?: AssetKind;
      name?: string;
      projectId?: number;
      verifyListed?: boolean;
      workspaceDir?: string;
    }
  ): Promise<import('../lingju/assets.ts').SingleAssetUploadResult> {
    assertCondition(
      typeof args.filePath === 'string' && args.filePath.trim().length > 0,
      'INVALID_INPUT',
      '请提供要上传的本地图片文件路径'
    );
    const kind: AssetKind = args.kind ?? 'character';
    assertCondition(
      ['character', 'scene', 'item', 'reference'].includes(kind),
      'INVALID_INPUT',
      `不支持的资产类别：${String(kind)}`
    );
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const filePath = isAbsolute(args.filePath) ? resolve(args.filePath) : resolve(workspaceRoot, args.filePath);
    const repo = await this.core.repositoryFor(workspaceRoot);
    const stored = await this.core.ownedState(repo, workspaceRoot);
    const { client, connection } = await this.core.buildClient({ requireAuth: true });
    assertCondition(
      client && connection.status === 'connected',
      'LOGIN_REQUIRED',
      connection.message || '请先登录灵矩账号'
    );
    let projectId = args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    if (!projectId) {
      const projects = await client!.listAllManualProjects();
      if (projects.length === 1) projectId = projects[0]!.id;
    }
    assertCondition(
      Boolean(projectId && Number.isSafeInteger(projectId) && projectId > 0),
      'INVALID_INPUT',
      '请先在上方项目列表中点击选择一个目标项目，再上传补充资产'
    );
    const boundProject = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(!boundProject || boundProject === projectId, 'SCOPE_CHANGED', '目标与当前绑定项目不同，已停止上传');
    if (stored.plan?.selectedProject) {
      assertCondition(
        this.core.ownerScopeFor(connection, projectId!) === stored.plan.ownerScope,
        'SCOPE_CHANGED',
        '账号或项目已切换，已停止上传'
      );
      assertCondition(
        !(await this.core.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)),
        'REVISION_CONFLICT',
        '请先刷新并复核迁移图库'
      );
    }
    const uploader = new LingjuUploader(client!, this.core.fetchImpl, this.core.cfg.extraMediaHosts ?? []);
    this.core.say(workspaceRoot, '正在上传补充资产至灵矩项目资产库');
    return uploadSingleAssetToLingju({
      client: client!,
      uploader,
      projectId: projectId!,
      filePath,
      kind,
      name: args.name,
      verifyListed: args.verifyListed,
      onProgress: (msg) => this.core.say(workspaceRoot, msg)
    });
  }

  async uploadSingleAssetData(
    sessionId: string,
    args: {
      fileName: string;
      dataBase64: string;
      kind?: AssetKind;
      name?: string;
      projectId?: number;
      verifyListed?: boolean;
      workspaceDir?: string;
    }
  ): Promise<import('../lingju/assets.ts').SingleAssetUploadResult> {
    assertCondition(
      typeof args.fileName === 'string' && args.fileName.trim().length > 0,
      'INVALID_INPUT',
      '请选择要上传的本地图片文件'
    );
    const cleanName = args.fileName.trim().replace(/[\\/:*?"<>|]/g, '_');
    assertCondition(
      /\.(png|jpe?g|webp)$/i.test(cleanName),
      'INVALID_INPUT',
      '单个补充资产仅支持 PNG / JPEG / WebP 图片'
    );
    assertCondition(
      typeof args.dataBase64 === 'string' && args.dataBase64.length > 0,
      'INVALID_INPUT',
      '读取到的文件内容为空'
    );
    const base64 = args.dataBase64.replace(/^data:[^;]+;base64,/i, '');
    const bytes = Buffer.from(base64, 'base64');
    assertCondition(bytes.length > 0, 'INVALID_INPUT', '读取到的文件内容为空');
    assertCondition(bytes.length <= 25 * 1024 * 1024, 'INVALID_INPUT', '图片超过 25MB 上限');
    const tempDir = await mkdtemp(join(tmpdir(), 'jiangxu-single-'));
    try {
      const tempFile = join(tempDir, cleanName);
      await writeFile(tempFile, bytes);
      return await this.uploadSingleAsset(sessionId, {
        filePath: tempFile,
        kind: args.kind,
        name: args.name,
        projectId: args.projectId,
        verifyListed: args.verifyListed,
        workspaceDir: args.workspaceDir
      });
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
