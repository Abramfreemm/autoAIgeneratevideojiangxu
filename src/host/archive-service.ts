// Local script and snapshot library operations.
import { StudioCore } from './core.ts';
import { readFile, stat } from 'node:fs/promises';

import { assertCondition } from '../shared/errors.ts';

import { deleteShelfEntry, queryShelf, singleEntry, SCRIPT_MAX } from '../storage/archive.ts';
import type { ShelfQuery, ShelfPage } from '../shared/archive.ts';

import { assertPathInsideWorkspace, listWorkspaceScripts } from '../core/planner.ts';

export class ArchiveService {
  private readonly core: StudioCore;

  constructor(core: StudioCore) {
    this.core = core;
  }

  async archive(sessionId: string, args: ShelfQuery): Promise<ShelfPage> {
    assertCondition(
      ['list', 'read', 'save', 'store', 'delete'].includes(args.action),
      'INVALID_INPUT',
      '未知的工程库操作'
    );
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
    if (args.action === 'delete') {
      const id = args.id;
      assertCondition(typeof id === 'string', 'INVALID_INPUT', '请选择要删除的档案');
      const deleted = await deleteShelfEntry(this.core.dataDir, id, allow);
      if (deleted.kind === 'current' && deleted.root) this.core.forgetRepository(deleted.root);
      return { entries: [], total: 0, offset: 0, more: false, unreadable: 0, deleted };
    }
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
