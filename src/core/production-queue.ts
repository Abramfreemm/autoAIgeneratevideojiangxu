import type { ProjectPlan, ShotPlan, VideoJobRecord } from '../shared/types.ts';

export const DEFAULT_BATCH_LIMIT = 3;
export const MAX_BATCH_LIMIT = 50;

/** The only durable state. Running, checkboxes, receipts and plan contents are deliberately transient. */
export interface QueueSettings {
  ids: string[];
  limit: number;
}

/** Synchronous, browser-safe FNV-1a namespace, not an authentication token. Revisions share one queue. */
export function queueStorageKey(
  plan: Pick<ProjectPlan, 'workspaceRoot' | 'ownerScope' | 'selectedProject' | 'scriptName'>
): string {
  const scope = JSON.stringify([
    plan.workspaceRoot,
    plan.ownerScope,
    plan.selectedProject?.id ?? null,
    plan.scriptName
  ]);
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(scope)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  }
  return `jiangxu:production:v1:${hash.toString(16).padStart(16, '0')}`;
}

// Pre-1.3 keys used an abbreviated spelling (the missing letter was the third).
// Read that exact same-scope key only when the current one is absent. Never import running state.
export function storedQueue(storage: Pick<Storage, 'getItem'>, key: string): QueueSettings {
  const current = storage.getItem(key);
  if (current !== null || !/^jiangxu:production:v1:[a-f0-9]{16}$/.test(key)) return readQueue(current);
  return readQueue(storage.getItem(key.slice(0, 2) + key.slice(3)));
}

function batchLimit(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(1, Math.min(MAX_BATCH_LIMIT, Math.floor(value)))
    : DEFAULT_BATCH_LIMIT;
}

function settings(ids: unknown, limit: unknown): QueueSettings {
  // Only compact shot identifiers, never paths, prompts, or arbitrary objects from browser storage.
  const valid = Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === 'string' && /^[\w-][\w.-]{0,79}$/.test(id))
    : [];
  return { ids: [...new Set(valid)], limit: batchLimit(limit) };
}

export function readQueue(raw: string | null): QueueSettings {
  try {
    const data = raw && JSON.parse(raw);
    return settings(data?.ids, data?.limit);
  } catch {
    return settings([], DEFAULT_BATCH_LIMIT);
  }
}

export function serializeQueue(queue: QueueSettings): string {
  return JSON.stringify(settings(queue.ids, queue.limit));
}

export type QueueChange =
  | { type: 'add'; shots: readonly ShotPlan[]; checked?: ReadonlySet<string> }
  | { type: 'remove'; ids: ReadonlySet<string> }
  | { type: 'clear' }
  | { type: 'limit'; limit: number };

export function editQueue(queue: QueueSettings, change: QueueChange): QueueSettings {
  switch (change.type) {
    case 'add': {
      // Add from the table, not just the eligible rows: dependencies may unlock much later.
      const added = change.shots.filter((s) => !change.checked || change.checked.has(s.id));
      return settings([...queue.ids, ...added.map((s) => s.id)], queue.limit);
    }
    case 'remove':
      return { ...queue, ids: queue.ids.filter((id) => !change.ids.has(id)) };
    case 'clear':
      return { ...queue, ids: [] };
    case 'limit':
      return { ...queue, limit: batchLimit(change.limit) };
  }
}

export type QueueStatus =
  'ready' | 'done' | 'running' | 'failed' | 'unknown' | 'error' | 'model' | 'previous' | 'tail' | 'outside';
export interface QueueRow {
  id: string;
  status: QueueStatus;
  previous?: string;
  issue?: string;
  canRetry?: boolean;
}

function slot(row: Pick<ShotPlan, 'episode' | 'segmentNo'>): string {
  return `${row.episode}:${row.segmentNo}`;
}

/** Compute from the current table and existing polling snapshots only, never from the queue's insertion order. */
export function planQueue(plan: ProjectPlan, jobs: readonly VideoJobRecord[], queue: QueueSettings) {
  const table = new Map(plan.shots.map((s) => [s.id, s]));
  const successes = new Map<string, Set<string | undefined>>();
  const running = new Set<string>();
  const failed = new Set<string>();
  const unknownSlots = new Set<string>();
  const unknownIds = new Set<string>();
  for (const job of jobs) {
    if (job.ownerScope !== plan.ownerScope || job.projectId !== plan.selectedProject?.id) continue;
    // The quote endpoint blocks the entire episode/segment slot even after a revision or renumbering.
    if (job.status === 'submission_unknown') {
      unknownSlots.add(slot(job));
      unknownIds.add(job.shotId);
      continue;
    }
    if (!job.lineage || table.get(job.shotId)?.lineage !== job.lineage) continue;
    if (job.status === 'succeeded') {
      const tasks = successes.get(job.shotId) ?? new Set<string | undefined>();
      tasks.add(job.taskId);
      successes.set(job.shotId, tasks);
    } else if (job.status === 'failed' || job.status === 'rejected') failed.add(job.shotId);
    else running.add(job.shotId);
  }
  const unconfirmed = (shot: ShotPlan) => unknownIds.has(shot.id) || unknownSlots.has(slot(shot));

  function blocker(shot: ShotPlan): QueueStatus | undefined {
    if (shot.issues.some((i) => i.code === 'TAIL_FRAME_MODIFIED' || i.code === 'WAITING_TAIL_FRAME')) return 'tail';
    if (!shot.modelCode.trim()) return 'model';
    if (!shot.lineage || shot.issues.some((i) => i.severity === 'error' || i.code === 'EDIT_NEEDS_REVIEW'))
      return 'error';
    if (plan.mode === 'workbench' && shot.previousShotId) {
      // The predecessor need not be queued. A matching success alone does not create a usable tail.
      const previous = table.get(shot.previousShotId);
      const tasks = successes.get(shot.previousShotId);
      if (!previous || previous.lineage !== shot.previousLineage || !tasks || unconfirmed(previous)) return 'previous';
      const tail = shot.references.find((ref) => ref.kind === 'tail_frame');
      if (!tail?.digest || !(tail.url || tail.localPath) || (tail.sourceTaskId && !tasks.has(tail.sourceTaskId)))
        return 'tail';
    }
    if (shot.references.some((ref) => (ref.url ? !ref.digest : !ref.localPath))) return 'error';
  }

  const remaining = new Set(queue.ids);
  const rows: QueueRow[] = [];
  const next: string[] = [];
  const limit = batchLimit(queue.limit);
  const counts = { ready: 0, done: 0, running: 0, waiting: 0, review: 0 };
  for (const shot of plan.shots) {
    if (!remaining.delete(shot.id)) continue;
    const blocked = blocker(shot);
    const status = unconfirmed(shot)
      ? 'unknown'
      : successes.has(shot.id)
        ? 'done'
        : running.has(shot.id)
          ? 'running'
          : failed.has(shot.id)
            ? 'failed'
            : (blocked ?? 'ready');
    rows.push({
      id: shot.id,
      status,
      previous: shot.previousShotId,
      canRetry: status === 'failed' && !blocked,
      issue: shot.issues.find((i) => i.severity === 'error')?.message
    });
    if (status === 'ready' && next.length < limit) next.push(shot.id);
    if (status === 'ready' || status === 'done' || status === 'running') counts[status]++;
    else if (status === 'tail' || status === 'previous') counts.waiting++;
    else counts.review++;
  }
  // A plan can temporarily cover fewer episodes. Keep those IDs manageable, but never select them.
  for (const id of remaining) rows.push({ id, status: 'outside' });
  counts.review += remaining.size;
  return { revision: plan.revision, rows, counts, next };
}

export interface QueueRun {
  revision: string;
  expected: ReadonlySet<string>;
}

/** A selection may disappear because the panel reconciled new receipts, or because the user edited it.
 * Only the former permits advancing. Never top up a partial selection or retry a failed shot. */
export function queueStep(
  run: QueueRun | null,
  report: ReturnType<typeof planQueue>,
  checked: ReadonlySet<string>,
  disabled: boolean,
  visible: boolean
): 'wait' | 'version' | 'manual' | 'complete' | 'select' {
  if (!run) return 'wait';
  if (run.revision !== report.revision) return 'version';
  if (disabled || !visible) return 'wait';
  for (const id of checked) if (!run.expected.has(id)) return 'manual';
  if (checked.size !== run.expected.size) {
    const removed = new Set(run.expected);
    for (const id of checked) removed.delete(id);
    for (const row of report.rows) {
      if (['running', 'done', 'unknown', 'failed'].includes(row.status)) removed.delete(row.id);
    }
    if (removed.size) return 'manual';
  }
  if (checked.size) return 'wait';
  if (report.counts.done === report.rows.length) return 'complete';
  return report.next.length ? 'select' : 'wait';
}
