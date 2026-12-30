// Cloud asset inspection, previews and uploads.
import { StudioCore } from './core.ts';
import { readFile, writeFile, mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises';
import { detectMediaFormat } from '../shared/media-domains.ts';

import { scanLocalAssets } from '../core/asset-matcher.ts';
import { applyAssetNamingPlan, buildAssetNamingPlan } from '../core/asset-naming.ts';

import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import type { AssetKind, CatalogAsset } from '../shared/types.ts';
import { ASSET_KIND_FOLDER_ALIASES } from '../shared/asset-kinds.ts';
import { assertCondition } from '../shared/errors.ts';
import { sha256Hex } from '../shared/crypto.ts';

import { LingjuUploader } from '../lingju/uploader.ts';

import { scanDigest, scanAssetFolder, uploadAssetFolderToLingju, uploadSingleAssetToLingju } from '../lingju/assets.ts';
import type { AssetUploadProgress } from '../lingju/assets.ts';

import { assertPathInsideWorkspace, listWorkspaceScripts } from '../core/planner.ts';

export class AssetService {
  private readonly core: StudioCore;
  private readonly uploadProgress = new Map<string, AssetUploadProgress>();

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

  async previewAssetNaming(
    sessionId: string,
    args: { script?: string; workspaceDir?: string }
  ): Promise<import('../core/asset-naming.ts').AssetNamingReport> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const scripts = await listWorkspaceScripts(workspaceRoot);
    const script = args.script?.trim() || scripts[0];
    assertCondition(
      Boolean(script && scripts.includes(script)),
      'INVALID_INPUT',
      '请先在「工程与编排」选择工程根目录中的 TXT / DOCX 剧本'
    );
    return buildAssetNamingPlan(workspaceRoot, script!);
  }

  async assetUploadProgress(sessionId: string, args: { workspaceDir?: string }): Promise<AssetUploadProgress> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return (
      this.uploadProgress.get(workspaceRoot) ?? {
        active: false,
        phase: 'idle',
        message: '',
        folderIndex: 0,
        folderCount: 0,
        itemIndex: 0,
        itemTotal: 0,
        uploaded: 0,
        skipped: 0,
        failed: 0
      }
    );
  }

  /** Delete every asset-library entry of the current project, then clear the local panel state. */
  async clearCloudProject(
    sessionId: string,
    args: { projectId?: number; workspaceDir?: string }
  ): Promise<{ projectId: number; deleted: number; byKind: Record<string, number> }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const repo = await this.core.repositoryFor(workspaceRoot);
    const stored = await this.core.ownedState(repo, workspaceRoot);
    const { client, connection } = await this.core.buildClient({ requireAuth: true });
    assertCondition(
      client && connection.status === 'connected',
      'LOGIN_REQUIRED',
      connection.message || '请先登录灵矩账号'
    );
    const projectId = args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(
      Boolean(projectId && Number.isSafeInteger(projectId) && projectId > 0),
      'INVALID_INPUT',
      '请先选择要清理的灵矩项目'
    );
    const boundProject = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(!boundProject || boundProject === projectId, 'SCOPE_CHANGED', '目标与当前绑定项目不同，已停止清理');
    if (stored.plan?.selectedProject) {
      assertCondition(
        this.core.ownerScopeFor(connection, projectId!) === stored.plan.ownerScope,
        'SCOPE_CHANGED',
        '账号或项目已切换，已停止清理'
      );
    }
    const byKind: Record<string, number> = {};
    let deleted = 0;
    for (const kind of ['character', 'scene', 'item', 'reference'] as const) {
      const rows = await client!.listAssetTasks(kind, projectId!);
      const count = await client!.deleteAssetTasks(projectId!, rows.map((row) => String(row.id ?? '')).filter(Boolean));
      byKind[kind] = count;
      deleted += count;
    }
    await repo.resetWorkspaceState();
    this.core.forgetRepository(workspaceRoot);
    this.core.quotesBySession.delete(sessionId);
    this.uploadProgress.delete(workspaceRoot);
    this.core.say(workspaceRoot, `已清理云端资产 ${deleted} 项，面板已恢复为等待新项目状态`);
    return { projectId: projectId!, deleted, byKind };
  }

  async renameAndUploadAssets(
    sessionId: string,
    args: { script: string; digest: string; projectId?: number; workspaceDir?: string }
  ): Promise<{
    report: import('../core/asset-naming.ts').AssetNamingReport;
    renamed: number;
    logPath: string;
    uploads: Array<{ folder: string; total: number; uploaded: number; skipped: number; failed: number }>;
    warnings: string[];
    uploaded: number;
    skipped: number;
    failed: number;
  }> {
    const workspaceRoot = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const initialProgress: AssetUploadProgress = {
      active: true,
      phase: 'renaming',
      message: '正在按剧本场次重命名本地资产',
      folderIndex: 0,
      folderCount: 0,
      itemIndex: 0,
      itemTotal: 0,
      uploaded: 0,
      skipped: 0,
      failed: 0
    };
    this.uploadProgress.set(workspaceRoot, initialProgress);
    const updateProgress = (patch: Partial<AssetUploadProgress>) => {
      const current = this.uploadProgress.get(workspaceRoot) ?? initialProgress;
      this.uploadProgress.set(workspaceRoot, { ...current, ...patch });
    };
    const scripts = await listWorkspaceScripts(workspaceRoot);
    assertCondition(scripts.includes(args.script), 'INVALID_INPUT', '剧本不在当前工程根目录，请重新选择');
    const report = await buildAssetNamingPlan(workspaceRoot, args.script);
    assertCondition(report.digest === args.digest, 'REVISION_CONFLICT', '命名方案已变化，请重新扫描预览后再执行');

    const repo = await this.core.repositoryFor(workspaceRoot);
    const stored = await this.core.ownedState(repo, workspaceRoot);
    const { client, connection } = await this.core.buildClient({ requireAuth: true });
    assertCondition(
      client && connection.status === 'connected',
      'LOGIN_REQUIRED',
      connection.message || '请先登录灵矩账号'
    );
    const projectId = args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(
      Boolean(projectId && Number.isSafeInteger(projectId) && projectId > 0),
      'INVALID_INPUT',
      '请先在「工程与编排」选择目标灵矩项目，再执行命名并上传'
    );
    const boundProject = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(!boundProject || boundProject === projectId, 'SCOPE_CHANGED', '目标与当前绑定项目不同，已停止操作');
    if (stored.plan?.selectedProject) {
      assertCondition(
        this.core.ownerScopeFor(connection, projectId!) === stored.plan.ownerScope,
        'SCOPE_CHANGED',
        '账号或项目已切换，已停止操作'
      );
      assertCondition(
        !(await this.core.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)),
        'REVISION_CONFLICT',
        '请先刷新并复核迁移图库'
      );
    }

    this.core.say(workspaceRoot, '正在按剧本场次重命名本地资产');
    updateProgress({ phase: 'renaming', message: '正在按剧本场次重命名本地资产' });
    const applied = await applyAssetNamingPlan(workspaceRoot, report, rename);
    const logDir = join(workspaceRoot, '匠序', '资产命名');
    await mkdir(logDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const logRel = `匠序/资产命名/${stamp}-资产命名对照.csv`;
    const csvEscape = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const csv = [
      ['原相对路径', '新相对路径', '类别', '完整场次', 'SHA256'].join(','),
      ...applied.mapping.map((item) =>
        [
          csvEscape(item.relativePath),
          csvEscape(item.newRelativePath),
          csvEscape(item.kind),
          csvEscape(item.scenes.join(' ')),
          csvEscape(item.sha256)
        ].join(',')
      )
    ].join('\n');
    await writeFile(join(workspaceRoot, logRel), `${csv}\n`, 'utf8');

    const knownFolders = new Set(
      [...Object.values(ASSET_KIND_FOLDER_ALIASES).flat(), '资产'].map((name) => name.toLowerCase())
    );
    const folders = [
      ...new Set(
        report.items
          .map((item) => item.newRelativePath.split('/')[0] ?? '')
          .filter((folder) => folder && knownFolders.has(folder.toLowerCase()))
      )
    ];
    const uploader = new LingjuUploader(client!, this.core.fetchImpl, this.core.cfg.extraMediaHosts ?? []);
    const uploads: Array<{ folder: string; total: number; uploaded: number; skipped: number; failed: number }> = [];
    const warnings = [...report.warnings];
    updateProgress({
      phase: 'uploading',
      message: folders.length ? `准备上传 ${folders.length} 个资产文件夹` : '没有需要上传的资产文件夹',
      folderIndex: 0,
      folderCount: folders.length,
      itemIndex: 0,
      itemTotal: 0
    });
    try {
      for (const [folderIndex, folder] of folders.entries()) {
        const folderPath = join(workspaceRoot, folder);
        const folderInfo = await stat(folderPath).catch(() => undefined);
        if (!folderInfo?.isDirectory()) continue;
        this.core.say(workspaceRoot, `正在上传资产文件夹：${folder}`);
        updateProgress({
          phase: 'uploading',
          message: `正在上传 ${folder}（${folderIndex + 1}/${folders.length}）`,
          folder,
          folderIndex: folderIndex + 1,
          folderCount: folders.length,
          itemIndex: 0,
          itemTotal: 0
        });
        const nameOverrides = Object.fromEntries(
          report.items
            .filter((item) => item.newRelativePath.startsWith(`${folder}/`))
            .map((item) => [item.newRelativePath.slice(folder.length + 1), item.uploadName])
        );
        const result = await uploadAssetFolderToLingju({
          client: client!,
          uploader,
          projectId: projectId!,
          folderPath,
          defaultKind: 'reference',
          skipExisting: true,
          dryRun: false,
          verifyListed: true,
          nameOverrides,
          onProgress: (message) => this.core.say(workspaceRoot, message),
          onProgressDetail: (detail) =>
            updateProgress({
              phase: 'uploading',
              message: `上传 ${folder} · ${detail.index}/${detail.total} · ${detail.name}`,
              folder,
              folderIndex: folderIndex + 1,
              folderCount: folders.length,
              itemIndex: detail.index,
              itemTotal: detail.total
            })
        });
        const current = this.uploadProgress.get(workspaceRoot) ?? initialProgress;
        updateProgress({
          uploaded: current.uploaded + result.uploaded,
          skipped: current.skipped + result.skipped,
          failed: current.failed + result.failed,
          itemIndex: result.total,
          itemTotal: result.total,
          message: `${folder} 上传完成：成功 ${result.uploaded}，跳过 ${result.skipped}，失败 ${result.failed}`
        });
        warnings.push(...result.warnings);
        uploads.push({
          folder,
          total: result.total,
          uploaded: result.uploaded,
          skipped: result.skipped,
          failed: result.failed
        });
      }
    } catch (err) {
      updateProgress({
        active: false,
        phase: 'error',
        message: `资产上传失败：${err instanceof Error ? err.message : String(err)}`
      });
      throw err;
    }
    const uploaded = uploads.reduce((sum, item) => sum + item.uploaded, 0);
    const skipped = uploads.reduce((sum, item) => sum + item.skipped, 0);
    const failed = uploads.reduce((sum, item) => sum + item.failed, 0);
    updateProgress({
      active: false,
      phase: 'done',
      message: `资产命名上传完成：改名 ${applied.renamed}，上传 ${uploaded}，跳过 ${skipped}，失败 ${failed}`,
      uploaded,
      skipped,
      failed
    });
    return {
      report,
      renamed: applied.renamed,
      logPath: logRel,
      uploads,
      warnings: [...new Set(warnings)],
      uploaded,
      skipped,
      failed
    };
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
