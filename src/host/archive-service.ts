// Local script and snapshot library operations.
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

export class ArchiveService {
  private readonly core: StudioCore;

  constructor(core: StudioCore) {
    this.core = core;
  }

  async archive(sessionId: string, args: ShelfQuery): Promise<ShelfPage> {
    assertCondition(['list', 'read', 'save', 'store'].includes(args.action), 'INVALID_INPUT', '未知的工程库操作');
    const connection = await this.core.authBridge.connectionState();
    const allow = (owner: string, id?: number) =>
      id === undefined
        ? owner === 'local'
        : Boolean(
            Number.isSafeInteger(id) &&
            id > 0 &&
            connection.status === 'connected' &&
            owner === this.core.ownerScopeFor(connection, id)
          );
    if (args.action === 'list' || args.action === 'read') return queryShelf(this.core.dataDir, args, allow);
    const root = await this.core.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.core.withLock(root, async () => {
      const repo = await this.core.repositoryFor(root);
      const state = await this.core.ownedState(repo, root);
      const project = state.plan?.selectedProject ?? state.selectedProject;
      const owner = state.plan?.ownerScope ?? (project ? this.core.ownerScopeFor(connection, project.id) : 'local');
      assertCondition(
        allow(owner, project?.id) && (!state.plan || state.plan.workspaceRoot === root),
        'SCOPE_CHANGED',
        '当前账号与工程不一致，未写入档案'
      );
      if (args.action === 'save') {
        assertCondition(
          state.plan && args.revision === state.plan.revision,
          'REVISION_CONFLICT',
          '请先读取最新稿，再保存快照'
        );
        return singleEntry(await repo.checkpoint(state));
      }
      assertCondition(
        typeof args.script === 'string' && (await listWorkspaceScripts(root)).includes(args.script),
        'INVALID_INPUT',
        '只能存入该工程根目录的 TXT 或 DOCX 剧本'
      );
      const file = await assertPathInsideWorkspace(root, args.script);
      const info = await stat(file);
      assertCondition(info.isFile() && info.size <= SCRIPT_MAX, 'INVALID_INPUT', '原稿必须是 32 MiB 以内的文件');
      return singleEntry(await repo.archiveScript(root, owner, args.script, await readFile(file), project));
    });
  }
}
