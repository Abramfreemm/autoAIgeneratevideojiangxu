import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import { assertCondition } from '../shared/errors.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { extractScriptLinesFromBuffer } from '../blocking/docx.ts';
import type { ShelfEntry, ShelfKind, ShelfPage, ShelfQuery, ShelfRow } from '../shared/archive.ts';
import type { ProjectPlan, VideoJobRecord } from '../shared/types.ts';
import type { StoredWorkspaceState } from './repository.ts';

const compress = promisify(gzip),
  expand = promisify(gunzip);
const MAX_STATE = 128 * 1024 * 1024;
export const SCRIPT_MAX = 32 * 1024 * 1024;
const HASH = /^[a-f0-9]{64}$/;
const WORKSPACE = /^[a-f0-9]{24}$/;
const keyFor = (root: string) => sha256Hex(process.platform === 'win32' ? root.toLowerCase() : root).slice(0, 24);
const directory = (base: string) => join(base, 'archive-v1');
export type LibraryAccess = (owner: string, projectId?: number) => boolean;
interface RecordMeta extends ShelfEntry {
  owner: string;
  fileHash: string;
}

async function plainDirectory(path: string, create = false) {
  if (create) await mkdir(path, { recursive: true, mode: 0o700 });
  const info = await lstat(path);
  assertCondition(info.isDirectory() && !info.isSymbolicLink(), 'WORKSPACE_ACCESS_DENIED', '存档目录必须是普通目录');
}
async function bounded(path: string, max: number) {
  const st = await lstat(path);
  assertCondition(st.isFile() && !st.isSymbolicLink() && st.size <= max, 'INVALID_INPUT', '存档文件过大或不可用');
  const bytes = await readFile(path);
  assertCondition(bytes.length <= max, 'INVALID_INPUT', '存档文件超过读取上限');
  return bytes;
}
function missing(err: unknown) {
  return (err as NodeJS.ErrnoException)?.code === 'ENOENT';
}
function summary(
  plan: ProjectPlan,
  updatedAt: number,
  jobs: VideoJobRecord[],
  edits: number,
  kind: 'current' | 'snapshot'
): RecordMeta {
  const id = sha256Hex([
    plan.workspaceRoot,
    plan.ownerScope,
    plan.selectedProject?.id,
    plan.scriptName,
    plan.sourceDigest,
    plan.revision,
    kind
  ]);
  return {
    id,
    kind,
    root: plan.workspaceRoot,
    script: plan.scriptName,
    name: plan.selectedProject?.name || plan.scriptName,
    projectId: plan.selectedProject?.id,
    revision: plan.revision,
    updatedAt,
    digest: plan.sourceDigest,
    owner: plan.ownerScope,
    fileHash: '',
    shots: plan.shots.length,
    episodes: new Set(plan.shots.map((s) => s.episode)).size,
    edits,
    seconds: plan.shots.reduce((n, s) => n + s.duration, 0),
    issues: plan.shots.filter((s) => s.issues.some((i) => i.severity === 'error')).length,
    receipts: jobs.length,
    successes: jobs.filter((j) => j.status === 'succeeded').length
  };
}
const publicEntry = ({ owner: _owner, fileHash: _fileHash, ...entry }: RecordMeta): ShelfEntry => entry;
function receiptInfo(jobs: VideoJobRecord[], plan: ProjectPlan) {
  return jobs
    .filter((j) => j.ownerScope === plan.ownerScope && j.projectId === plan.selectedProject?.id)
    .map(({ shotId, status, taskId, lineage }) => ({ shotId, status, taskId, lineage }));
}
type ReceiptInfo = ReturnType<typeof receiptInfo>;
function planRows(plan: ProjectPlan, jobs: ReceiptInfo, offset: number): ShelfRow[] {
  return plan.shots.slice(offset, offset + 5).map((s) => ({
    id: s.id,
    source: s.source,
    direction: s.direction,
    heading: s.heading,
    duration: s.duration,
    assets: s.references.map((r) => `${r.slotKey} · ${r.refKey ? r.label : '未绑定'}`),
    issues: s.issues.map((i) => i.message),
    receipts: jobs
      .filter((j) => j.shotId === s.id)
      .map((j) => ({ taskId: j.taskId, status: j.status, matching: j.lineage === s.lineage }))
  }));
}
async function publish(base: string, meta: RecordMeta, body: Buffer) {
  const dir = directory(base);
  await plainDirectory(base, true);
  await plainDirectory(dir, true);
  const content = join(dir, meta.id + '.gz'),
    index = join(dir, meta.id + '.json');
  assertCondition(body.length <= MAX_STATE, 'INVALID_INPUT', '工程过大，已取消覆盖，请先独立备份');
  try {
    const saved = JSON.parse((await bounded(index, 65536)).toString()) as RecordMeta;
    assertCondition(
      saved.id === meta.id &&
        saved.owner === meta.owner &&
        saved.kind === meta.kind &&
        saved.root === meta.root &&
        saved.digest === meta.digest &&
        saved.fileHash === meta.fileHash,
      'REVISION_CONFLICT',
      '存档内容不一致，已保留当前版本'
    );
    const bytes = await bounded(content, MAX_STATE);
    assertCondition(sha256Hex(bytes) === saved.fileHash, 'REVISION_CONFLICT', '已有存档校验失败，未覆盖');
    return publicEntry(saved);
  } catch (err) {
    if (!missing(err)) throw err;
  }
  // The small index is the commit point. A partial write must never become a selectable snapshot.
  const token = randomUUID();
  await writeFile(content + '.' + token + '.tmp', body, { flag: 'wx' });
  await rename(content + '.' + token + '.tmp', content);
  await writeFile(index + '.' + token + '.tmp', JSON.stringify(meta), { flag: 'wx' });
  await rename(index + '.' + token + '.tmp', index);
  return publicEntry(meta);
}
export async function saveCheckpoint(base: string, state: StoredWorkspaceState, jobs: VideoJobRecord[]) {
  const plan = state.plan;
  assertCondition(plan, 'INVALID_INPUT', '当前工程还没有可存档的编排');
  const receipts = receiptInfo(jobs, plan);
  const meta = summary(
    plan,
    Date.now(),
    jobs.filter((j) => j.ownerScope === plan.ownerScope && j.projectId === plan.selectedProject?.id),
    Object.keys(state.options.edits ?? {}).length,
    'snapshot'
  );
  // Keep the exact settings, edits, reference order and original receipt-to-shot relation, not credentials or media bytes.
  const data = Buffer.from(JSON.stringify({ state, receipts }));
  assertCondition(data.length <= MAX_STATE, 'INVALID_INPUT', '工程过大，快照无法完整保存');
  const bytes = await compress(data, { level: 4 });
  meta.fileHash = sha256Hex(bytes);
  meta.id = sha256Hex([meta.id, meta.fileHash]);
  return publish(base, meta, bytes);
}
export async function storeScript(
  base: string,
  root: string,
  owner: string,
  script: string,
  data: Buffer,
  project?: { id: number; name: string }
) {
  assertCondition(
    data.length > 0 && data.length <= SCRIPT_MAX && basename(script) === script && /\.(txt|docx)$/i.test(script),
    'INVALID_INPUT',
    '仅支持非空 TXT / DOCX 剧本，最大 32 MiB'
  );
  const lines = extractScriptLinesFromBuffer(data, script);
  assertCondition(
    lines.some((l) => l.trim()),
    'INVALID_INPUT',
    '剧本没有可读文字'
  );
  const digest = sha256Hex(data),
    body = await compress(data, { level: 4 });
  const id = sha256Hex(['script', root, owner, project?.id, script, digest]);
  return publish(
    base,
    {
      id,
      kind: 'script',
      root,
      script,
      name: project?.name || script,
      projectId: project?.id,
      owner,
      digest,
      fileHash: sha256Hex(body),
      updatedAt: Date.now(),
      bytes: data.length,
      shots: 0,
      episodes: 0,
      edits: 0,
      issues: 0,
      seconds: 0,
      receipts: 0,
      successes: 0
    },
    body
  );
}
export function singleEntry(entry: ShelfEntry): ShelfPage {
  return { entries: [entry], total: 1, offset: 0, more: false, unreadable: 0 };
}

function matchesRoot(root: string, key: string) {
  return typeof root === 'string' && isAbsolute(root) && keyFor(root) === key;
}
async function active(base: string, key: string, allow: LibraryAccess) {
  const state = JSON.parse(
    (await bounded(join(base, 'workspace-state.v1.json'), MAX_STATE)).toString()
  ) as StoredWorkspaceState;
  const plan = state.plan;
  if (!plan || !matchesRoot(plan.workspaceRoot, key) || !allow(plan.ownerScope, plan.selectedProject?.id)) return;
  let jobs: VideoJobRecord[] = [];
  try {
    jobs = Object.values<VideoJobRecord>(
      JSON.parse((await bounded(join(base, 'jobs.v1.json'), MAX_STATE)).toString())
    ).filter((j) => j.ownerScope === plan.ownerScope && j.projectId === plan.selectedProject?.id);
  } catch (err) {
    if (!missing(err)) throw err;
  }
  return {
    meta: summary(plan, state.updatedAt, jobs, Object.keys(state.options.edits ?? {}).length, 'current'),
    plan,
    jobs
  };
}
async function archivedRows(base: string, meta: RecordMeta, offset: number) {
  const bytes = await bounded(join(directory(base), meta.id + '.gz'), MAX_STATE);
  assertCondition(sha256Hex(bytes) === meta.fileHash, 'REVISION_CONFLICT', '存档摘要不符，已停止读取');
  const data = await expand(bytes, { maxOutputLength: meta.kind === 'script' ? SCRIPT_MAX : MAX_STATE });
  if (meta.kind === 'script') {
    assertCondition(sha256Hex(data) === meta.digest, 'REVISION_CONFLICT', '剧本存档与目录不一致');
    const lines = extractScriptLinesFromBuffer(data, meta.script);
    return {
      total: lines.length,
      rows: lines.slice(offset, offset + 40).map((source, i) => ({ id: String(offset + i + 1), source }))
    };
  }
  const { state, receipts } = JSON.parse(data.toString()) as { state: StoredWorkspaceState; receipts: ReceiptInfo };
  const plan = state.plan;
  assertCondition(
    plan &&
      plan.workspaceRoot === meta.root &&
      plan.revision === meta.revision &&
      plan.ownerScope === meta.owner &&
      plan.selectedProject?.id === meta.projectId &&
      plan.scriptName === meta.script &&
      plan.sourceDigest === meta.digest,
    'SCOPE_CHANGED',
    '此版本的归属或内容已变化'
  );
  return { total: plan.shots.length, rows: planRows(plan, receipts, offset) };
}
export async function queryShelf(dataDir: string, args: ShelfQuery, allow: LibraryAccess): Promise<ShelfPage> {
  const parent = join(dataDir, 'workspaces');
  assertCondition(
    (args.query === undefined || typeof args.query === 'string') &&
      (args.kind === undefined || ['current', 'script', 'snapshot'].includes(args.kind)),
    'INVALID_INPUT',
    '档案筛选条件无效'
  );
  const offset = args.offset ?? 0,
    term = (args.query ?? '').trim().toLowerCase();
  assertCondition(
    Number.isSafeInteger(offset) &&
      offset >= 0 &&
      (args.action === 'list' || (args.action === 'read' && HASH.test(args.id ?? ''))),
    'INVALID_INPUT',
    '请提供有效的存档编号和页码'
  );
  const items: ShelfEntry[] = [];
  let unreadable = 0;
  const add = (meta: RecordMeta) => {
    if (args.kind && args.kind !== meta.kind) return;
    if (
      !term ||
      [meta.script, meta.name, meta.root, meta.revision, meta.projectId].join(' ').toLowerCase().includes(term)
    )
      items.push(publicEntry(meta));
  };
  const page = (entry: RecordMeta, body: { total: number; rows: ShelfRow[] }): ShelfPage => ({
    entries: [publicEntry(entry)],
    offset,
    ...body,
    more: offset + body.rows.length < body.total,
    unreadable
  });
  let dirs;
  try {
    await plainDirectory(parent);
    dirs = await readdir(parent, { withFileTypes: true });
  } catch (e) {
    if (!missing(e)) throw e;
    dirs = [] as import('node:fs').Dirent[];
  }
  for (const entry of dirs) {
    if (!entry.isDirectory() || !WORKSPACE.test(entry.name)) continue;
    const base = join(parent, entry.name);
    if (!args.kind || args.kind === 'current') {
      try {
        const current = await active(base, entry.name, allow);
        if (current && args.action === 'list') add(current.meta);
        else if (current && current.meta.id === args.id)
          return page(current.meta, {
            total: current.plan.shots.length,
            rows: planRows(current.plan, receiptInfo(current.jobs, current.plan), offset)
          });
      } catch (e) {
        if (!missing(e)) unreadable++;
      }
    }
    if (args.kind === 'current') continue;
    const dir = directory(base);
    try {
      await plainDirectory(dir);
    } catch (e) {
      if (!missing(e)) unreadable++;
      continue;
    }
    const names = args.action === 'read' ? [args.id + '.json'] : await readdir(dir);
    for (const n of names) {
      if (!/^[a-f0-9]{64}\.json$/.test(n)) continue;
      let meta: RecordMeta;
      try {
        meta = JSON.parse((await bounded(join(dir, n), 65536)).toString());
        if (
          meta.id + '.json' !== n ||
          !matchesRoot(meta.root, entry.name) ||
          !['script', 'snapshot'].includes(meta.kind) ||
          !HASH.test(meta.fileHash)
        ) {
          unreadable++;
          continue;
        }
        if (!allow(meta.owner, meta.projectId) || (args.kind && args.kind !== meta.kind)) continue;
      } catch (e) {
        if (!missing(e)) unreadable++;
        continue;
      }
      if (args.action === 'read') return page(meta, await archivedRows(base, meta, offset));
      add(meta);
    }
  }
  assertCondition(args.action === 'list', 'REVISION_CONFLICT', '未找到可访问的记录或版本已变化，请刷新工程库');
  items.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  const entries = items.slice(offset, offset + 18);
  return { total: items.length, entries, offset, more: offset + entries.length < items.length, unreadable };
}

/** Delete one snapshot/script archive file or a whole project record. Local media is never touched. */
export async function deleteShelfEntry(
  dataDir: string,
  id: string,
  allow: LibraryAccess
): Promise<{ id: string; kind: ShelfKind; root?: string }> {
  assertCondition(HASH.test(id), 'INVALID_INPUT', '请提供有效的存档编号');
  const parent = join(dataDir, 'workspaces');
  let dirs;
  try {
    await plainDirectory(parent);
    dirs = await readdir(parent, { withFileTypes: true });
  } catch (err) {
    if (!missing(err)) throw err;
    dirs = [] as import('node:fs').Dirent[];
  }
  for (const entry of dirs) {
    if (!entry.isDirectory() || !WORKSPACE.test(entry.name)) continue;
    const base = join(parent, entry.name);
    try {
      const current = await active(base, entry.name, allow);
      if (current?.meta.id === id) {
        await rm(base, { recursive: true, force: true });
        return { id, kind: 'current', root: current.meta.root };
      }
    } catch (err) {
      if (!missing(err)) {
        /* try archived files below */
      }
    }
    const dir = directory(base);
    try {
      await plainDirectory(dir);
      const metaPath = join(dir, id + '.json');
      const meta = JSON.parse((await bounded(metaPath, 65536)).toString()) as RecordMeta;
      assertCondition(
        meta.id === id &&
          matchesRoot(meta.root, entry.name) &&
          ['snapshot', 'script'].includes(meta.kind) &&
          HASH.test(meta.fileHash) &&
          allow(meta.owner, meta.projectId),
        'SCOPE_CHANGED',
        '此档案归属或内容已变化，不能删除'
      );
      await rm(metaPath, { force: true });
      await rm(join(dir, id + '.gz'), { force: true });
      return { id, kind: meta.kind };
    } catch (err) {
      if (!missing(err) && (err as { code?: string }).code !== 'INVALID_INPUT') {
        /* continue scanning other workspaces */
      }
    }
  }
  assertCondition(false, 'INVALID_INPUT', '未找到可删除的档案');
}
