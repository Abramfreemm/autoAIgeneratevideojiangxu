import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BATCH_LIMIT,
  MAX_BATCH_LIMIT,
  editQueue,
  planQueue,
  queueStep,
  queueStorageKey,
  readQueue,
  serializeQueue,
  type QueueRun
} from '../../src/core/production-queue.ts';
import type { ProjectPlan, ShotPlan, VideoJobRecord } from '../../src/shared/types.ts';

const scope = 'fixture-only';
const shot = (n: number, patch: Partial<ShotPlan> = {}) =>
  ({
    id: `1-${n}`,
    episode: 1,
    segmentNo: n,
    lineage: `L${n}`,
    modelCode: 'demo',
    references: [],
    issues: [],
    prompt: '剧本文字不应写入浏览器存储',
    ...patch
  }) as ShotPlan;
const plan = (shots: ShotPlan[]) =>
  ({
    shots,
    mode: 'workbench',
    workspaceRoot: 'D:\\测试工作区',
    scriptName: '样例.txt',
    ownerScope: scope,
    selectedProject: { id: 42 },
    revision: 'v1'
  }) as ProjectPlan;
const receipt = (n: number, status: VideoJobRecord['status'], patch: Partial<VideoJobRecord> = {}) =>
  ({
    shotId: `1-${n}`,
    episode: 1,
    segmentNo: n,
    lineage: `L${n}`,
    ownerScope: scope,
    projectId: 42,
    status,
    taskId: `task-${n}`,
    ...patch
  }) as VideoJobRecord;
const all = (p: ProjectPlan, limit = 3) => ({ ids: p.shots.map((s) => s.id), limit });
const tail = {
  kind: 'tail_frame',
  digest: 'asset-digest',
  localPath: 'frames/local.png',
  sourceTaskId: 'task-1'
} as ShotPlan['references'][number];
const follow = (patch: Partial<ShotPlan> = {}) =>
  shot(2, { previousShotId: '1-1', previousLineage: 'L1', references: [tail], ...patch });
const run = (...ids: string[]): QueueRun => ({ revision: 'v1', expected: new Set(ids) });

test('浏览器键隔离工作区、账号、项目与剧本；改版保留队列但不持久化自动模式或敏感字段', () => {
  const p = plan([shot(1)]);
  const key = queueStorageKey(p);
  assert.match(key, /^jiangxu:production:v1:[a-f0-9]{16}$/);
  const revised = { ...p, revision: 'v2' };
  assert.equal(queueStorageKey(revised), key);
  const keys = [
    p,
    { ...p, workspaceRoot: 'D:\\另一个工作区' },
    { ...p, ownerScope: 'other' },
    { ...p, scriptName: '另一版.txt' },
    { ...p, selectedProject: { ...p.selectedProject!, id: 43 } },
    { ...p, selectedProject: undefined }
  ].map(queueStorageKey);
  assert.equal(new Set(keys).size, keys.length);
  const extended = { ...all(p), plan: p, auto: true, jobs: [receipt(1, 'processing')], token: 'fake' };
  assert.equal(serializeQueue(extended), '{"ids":["1-1"],"limit":3}');
  assert.deepEqual(readQueue(JSON.stringify(extended)), all(p));
  assert.deepEqual(readQueue(serializeQueue(all(p))), all(p));
});

test('损坏、缺失或篡改的浏览器数据不会恢复自动状态、非法 ID 或越界上限', () => {
  for (const raw of [null, '', 'not-json', 'null', '{"ids":true,"limit":"x","auto":true}']) {
    assert.deepEqual(readQueue(raw), { ids: [], limit: DEFAULT_BATCH_LIMIT });
  }
  const unsafe = {
    ids: ['1-2.1', '1-2.1', 12, {}, null, 'D:\\x', '../secret', 'https://example.invalid', ''],
    limit: 1e9
  };
  assert.deepEqual(readQueue(JSON.stringify(unsafe)), { ids: ['1-2.1'], limit: MAX_BATCH_LIMIT });
  const q = readQueue(null);
  assert.equal(editQueue(q, { type: 'limit', limit: -4 }).limit, 1);
  assert.equal(editQueue(q, { type: 'limit', limit: 3.7 }).limit, 3);
  assert.equal(editQueue(q, { type: 'limit', limit: NaN }).limit, DEFAULT_BATCH_LIMIT);
});

test('勾选入队只接受表内段，全表包含未解锁段；去重、移除、清空不修改原队列或批量设置', () => {
  const shots = [shot(1), follow({ references: [] }), shot(3)];
  const empty = { ids: [], limit: 1 };
  const added = editQueue(empty, { type: 'add', shots, checked: new Set(['1-3', 'not-in-plan']) });
  assert.deepEqual(added, { ids: ['1-3'], limit: 1 });
  const queue = editQueue(added, { type: 'add', shots });
  assert.deepEqual(editQueue(queue, { type: 'add', shots }), queue);
  assert.deepEqual(queue.ids, ['1-3', '1-1', '1-2']);
  const report = planQueue(plan(shots), [], queue);
  assert.deepEqual(
    report.rows.map((r) => r.id),
    ['1-1', '1-2', '1-3']
  );
  assert.deepEqual(report.next, ['1-1']);
  assert.deepEqual(editQueue(queue, { type: 'remove', ids: new Set(['1-1', '1-3']) }), { ids: ['1-2'], limit: 1 });
  assert.deepEqual(editQueue(queue, { type: 'clear' }), empty);
  assert.deepEqual(added.ids, ['1-3']);
  assert.equal(queue.ids.length, 3);
});

test('按当前编排而非入队顺序准备一批；切换集数时保留但不选表外 ID', () => {
  const p = plan([shot(10), shot(3), shot(2), shot(1)]);
  const q = { ids: ['1-1', '1-2', '1-3', '1-9', '1-10', '1-10'], limit: 2 };
  const report = planQueue(p, [receipt(3, 'processing')], q);
  assert.deepEqual(report.next, ['1-10', '1-2']);
  assert.deepEqual(report.rows.at(-1), { id: '1-9', status: 'outside' });
  assert.deepEqual(report.counts, { ready: 3, done: 0, running: 1, waiting: 0, review: 1 });
});

test('成功只认当前归属、项目、段号和 lineage；待核按原段或集内序号跨版本阻止重复选择', () => {
  const p = plan([shot(1), shot(2), shot(3), shot(4), shot(5), shot(6), shot(7)]);
  const jobs = [
    receipt(1, 'succeeded', { lineage: 'past' }),
    receipt(2, 'succeeded', { ownerScope: 'other' }),
    receipt(3, 'succeeded', { projectId: 99 }),
    receipt(4, 'succeeded'),
    receipt(5, 'submission_unknown', { lineage: 'past', shotId: 'old-number' }),
    receipt(6, 'submission_unknown', { segmentNo: 68, lineage: 'past' }),
    receipt(7, 'submission_unknown', { ownerScope: 'other' })
  ];
  const report = planQueue(p, jobs, all(p, 50));
  assert.deepEqual(report.next, ['1-1', '1-2', '1-3', '1-7']);
  assert.deepEqual(
    report.rows.map((r) => r.status),
    ['ready', 'ready', 'ready', 'done', 'unknown', 'unknown', 'ready']
  );
});

test('准备素材、排队、处理中均跳过；拒绝和失败只能手工选，后续已受理或成功不会仍标为失败', () => {
  const p = plan(Array.from({ length: 9 }, (_, i) => shot(i + 1)));
  const jobs = [
    receipt(1, 'preparing_references'),
    receipt(2, 'pending'),
    receipt(3, 'processing'),
    receipt(4, 'rejected'),
    receipt(5, 'failed'),
    receipt(6, 'failed', { lineage: 'other' }),
    receipt(7, 'failed'),
    receipt(7, 'succeeded'),
    receipt(8, 'processing'),
    receipt(8, 'rejected')
  ];
  const report = planQueue(p, jobs, all(p));
  assert.deepEqual(
    report.rows.map((r) => r.status),
    ['running', 'running', 'running', 'failed', 'failed', 'ready', 'done', 'running', 'ready']
  );
  assert.deepEqual(
    report.rows.filter((r) => r.canRetry).map((r) => r.id),
    ['1-4', '1-5']
  );
  assert.deepEqual(report.next, ['1-6', '1-9']);
});

test('空模型、错误、坏引用和尾帧待处理有独立原因；警告不误拦，失败且有阻塞不能手动勾选', () => {
  const p = plan([
    shot(1, { modelCode: '' }),
    shot(2, { issues: [{ code: 'MISSING_ASSET', severity: 'error', message: '缺图' }] }),
    shot(3, { issues: [{ code: 'WAITING_TAIL_FRAME', severity: 'error', message: '待尾帧' }] }),
    shot(4, { issues: [{ code: 'MISSING_ASSET', severity: 'warning', message: '允许跳过' }] }),
    shot(5, { references: [{ ...tail, kind: 'scene', localPath: undefined }] }),
    shot(6, { modelCode: '' })
  ]);
  const report = planQueue(p, [receipt(6, 'failed')], all(p));
  assert.deepEqual(
    report.rows.map((r) => r.status),
    ['model', 'error', 'tail', 'ready', 'error', 'failed']
  );
  assert.equal(report.rows[1]?.issue, '缺图');
  assert.equal(report.rows[5]?.canRetry, false);
  assert.deepEqual(report.next, ['1-4']);
});

test('前段不必入队；同场只认当前前段成功和可用尾帧，旧版本、旧来源任务及尾帧报错都不解锁', () => {
  const q = { ids: ['1-2'], limit: 3 };
  const success = [receipt(1, 'succeeded')];
  const status = (second: ShotPlan, jobs = success) => planQueue(plan([shot(1), second]), jobs, q).rows[0]?.status;
  assert.equal(status(follow()), 'ready');
  assert.equal(status(follow(), []), 'previous');
  assert.equal(status(follow(), [receipt(1, 'succeeded', { lineage: 'past' })]), 'previous');
  assert.equal(status(follow({ previousLineage: 'past' })), 'previous');
  assert.equal(status(follow({ references: [] })), 'tail');
  assert.equal(status(follow({ references: [{ ...tail, sourceTaskId: 'past' }] })), 'tail');
  assert.equal(status(follow({ references: [{ ...tail, localPath: undefined }] })), 'tail');
  assert.equal(
    status(follow({ issues: [{ severity: 'error', code: 'TAIL_FRAME_MODIFIED', message: '需要重新提取' }] })),
    'tail'
  );
  const flexible = { ...plan([shot(1), follow({ references: [] })]), mode: 'flexible' as const };
  assert.deepEqual(planQueue(flexible, [], q).next, ['1-2']);
});

test('默认暂停；自动仅在可见、未禁用、版本一致、选区为空时准备一批，不覆写人工选择或因回调重建循环', () => {
  const p = plan([shot(1), shot(2), shot(3)]);
  const r = planQueue(p, [], all(p, 2));
  const none = new Set<string>();
  assert.equal(queueStep(null, r, none, false, true), 'wait');
  assert.equal(queueStep(run(), r, none, true, true), 'wait');
  assert.equal(queueStep(run(), r, none, false, false), 'wait');
  assert.equal(queueStep(run(), r, none, false, true), 'select');
  assert.equal(queueStep(run(), { ...r, revision: 'v2' }, none, true, false), 'version');
  const active = run(...r.next);
  assert.equal(queueStep(active, r, new Set(['1-2', '1-1']), false, true), 'wait');
  assert.equal(queueStep(active, r, new Set(['1-1', '1-3']), false, true), 'manual');
  assert.equal(queueStep(active, r, new Set(['1-2']), false, true), 'manual');
  assert.equal(queueStep(active, r, none, false, true), 'manual');
});

test('已有回执移除已选后推进，不补齐部分已选，不自动处理失败；全部成功停止', () => {
  const p = plan([shot(1), shot(2), shot(3)]);
  const q = all(p, 2);
  const active = run('1-1', '1-2');
  const none = new Set<string>();
  const partial = planQueue(p, [receipt(1, 'processing')], q);
  assert.equal(queueStep(active, partial, new Set(['1-2']), false, true), 'wait');
  assert.equal(queueStep(active, partial, none, false, true), 'manual');
  const poll = planQueue(p, [receipt(1, 'succeeded'), receipt(2, 'failed')], q);
  assert.deepEqual(poll.next, ['1-3']);
  assert.equal(queueStep(active, poll, none, false, true), 'select');
  const pending = planQueue(p, [receipt(1, 'succeeded'), receipt(2, 'failed'), receipt(3, 'pending')], q);
  assert.equal(queueStep(run('1-3'), pending, none, false, true), 'wait');
  const done = planQueue(
    p,
    [1, 2, 3].map((n) => receipt(n, 'succeeded')),
    q
  );
  assert.equal(queueStep(run('1-3'), done, none, false, true), 'complete');
});
