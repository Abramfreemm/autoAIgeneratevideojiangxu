import assert from 'node:assert/strict';
import test from 'node:test';
import {
  productionState,
  selectionFor,
  editedDirection,
  directionDraft,
  MAX_GENERATION_RETRIES,
  generationRetryDelayMs,
  isAutoRetryableStatus,
  tailRetryDelayMs
} from '../../src/client/production.ts';
import { applyDirectionEdits } from '../../src/core/direction-edits.ts';
import type { PlanOptions, ProjectPlan, ShotPlan, VideoJobRecord } from '../../src/shared/types.ts';

const shot = (id: string, opts: Partial<ShotPlan> = {}) =>
  ({
    id,
    episode: 1,
    segmentNo: Number(id),
    lineage: `L${id}`,
    modelCode: 'M',
    source: '林：走吧。',
    direction: '中景。林：走吧。',
    prefix: '前缀',
    references: [],
    issues: [],
    ...opts
  }) as ShotPlan;
const receipt = (id: string, status: VideoJobRecord['status'], lineage = `L${id}`) =>
  ({ shotId: id, episode: 1, segmentNo: Number(id), status, lineage }) as VideoJobRecord;

test('平台生成失败与提交被拒都会自动重试；退避有上限且每个镜头重生成次数有上限', () => {
  assert.equal(isAutoRetryableStatus('failed'), true);
  assert.equal(isAutoRetryableStatus('rejected'), true);
  assert.equal(isAutoRetryableStatus('succeeded'), false);
  assert.equal(isAutoRetryableStatus('pending'), false);
  assert.equal(isAutoRetryableStatus('submission_unknown'), false);
  assert.equal(MAX_GENERATION_RETRIES, 6);
  assert.equal(generationRetryDelayMs(1), 30_000);
  assert.equal(generationRetryDelayMs(2), 60_000);
  assert.equal(generationRetryDelayMs(5), 300_000);
  assert.equal(generationRetryDelayMs(9), 300_000);
  assert.equal(tailRetryDelayMs(1), 5_000);
  assert.equal(tailRetryDelayMs(2), 10_000);
  assert.equal(tailRetryDelayMs(6), 60_000);
});
const opts = { mode: 'workbench' } as PlanOptions;
const plan = (shots: ShotPlan[]) =>
  ({ mode: 'workbench', shots, workspaceRoot: 'D:\\制作 空间', scriptName: '短剧.txt', revision: 'r1' }) as ProjectPlan;

test('试片只勾选一个可用版本；跳过未选模、阻塞、已成功、执行中、待核对镜头', () => {
  const rows = [
    shot('1', { modelCode: '' }),
    shot('2', { issues: [{ severity: 'error', code: 'MISSING_ASSET', message: 'missing' }] }),
    ...['3', '4', '5', '6', '7', '8'].map((id) => shot(id))
  ];
  const state = productionState(rows, [
    receipt('3', 'succeeded'),
    receipt('4', 'processing'),
    receipt('5', 'submission_unknown', 'older'),
    receipt('6', 'succeeded', 'older'),
    receipt('7', 'rejected'),
    receipt('8', 'pending'),
    receipt('3', 'failed', 'older')
  ]);
  assert.deepEqual([...selectionFor(state.available, 'trial')], ['6']);
  assert.deepEqual([...selectionFor(state.available, 'all')], ['6', '7']);
  assert.equal(selectionFor(state.available, 'none').size, 0);
  assert.deepEqual(
    state.retry.map((s) => s.id),
    ['7']
  );
  assert.equal(state.succeeded.has('6'), false);
});

test('只改前缀不重置已精修正文，原文只与未精修的自动正文联动', () => {
  const s = shot('1');
  assert.equal(editedDirection(s, s.source, s.direction, true), s.direction);
  assert.equal(editedDirection(s, '新原文', s.direction, true), s.direction);
  assert.equal(editedDirection({ ...s, direction: s.source }, '新原文', s.source, true), '新原文');
  assert.equal(editedDirection(s, '新原文', '人工正文', true), '人工正文');
});

test('精修草稿绑定工程、版本和目标；不携带剧本原文', () => {
  const p = plan([shot('1'), shot('2')]);
  const text = directionDraft(p, ['2']);
  assert.deepEqual(JSON.parse(text.split('\n')[1]!), {
    workspaceDir: p.workspaceRoot,
    script: p.scriptName,
    revision: 'r1',
    shotIds: ['2']
  });
  assert.ok(!text.includes(p.shots[0]!.source));
  assert.match(text, /不上传、不核价、不提交视频/);
});

test('精修按原顺序检查中英文、重复台词和画外音；无效批次不能部分写入', () => {
  const source = '△ 他抬头。\n甲：走！\n△格雷VO（低沉）： Go now.\n甲：走！';
  const p = plan([shot('1'), shot('2', { source })]);
  for (const bad of [
    '甲：走！\n△格雷VO（低沉）： Go now.',
    source.replace('VO', 'OS'),
    source.replace('Go now.', 'Stay.'),
    source + '@图1',
    source.replace('甲：走！', '')
  ]) {
    assert.throws(() =>
      applyDirectionEdits(
        p,
        opts,
        [
          { id: '1', direction: '近景。林：走吧。' },
          { id: '2', direction: bad }
        ],
        true
      )
    );
    assert.equal(p.shots[0]!.direction, '中景。林：走吧。');
  }
  const updated = applyDirectionEdits(p, opts, [{ id: '2', direction: '特写。' + source }], true);
  assert.equal(updated.plan.shots[1]!.direction, '特写。' + source);
  assert.notEqual(updated.plan.revision, p.revision);
});

test('精修前段使旧尾帧失效并沿连续镜头传播，不影响其他场次', () => {
  const p = plan([
    shot('1'),
    shot('2', { previousShotId: '1', previousLineage: 'L1', references: [{ kind: 'tail_frame', url: 'old' } as any] }),
    shot('3', { previousShotId: '2', previousLineage: 'L2' }),
    shot('4')
  ]);
  const { plan: result } = applyDirectionEdits(p, opts, [{ id: '1', direction: '全景。林：走吧。' }], true);
  assert.equal(result.shots[1]!.references[0]!.url, undefined);
  assert.ok(result.shots.slice(1, 3).every((s) => s.issues.some((i) => i.code === 'WAITING_TAIL_FRAME')));
  assert.equal(result.shots[3]!.lineage, 'L4');
});

test('各场下一段自动勾选：每场取第一个可生成段，已完成的场自动落到续接段', async () => {
  const { nextShotsPerScene, selectionFor } = await import('../../src/client/production.ts');
  const rows = [
    { id: '1-1.1', scene: '1-1', episode: 1, segmentNo: 1, lineage: 'a' },
    { id: '1-1.2', scene: '1-1', episode: 1, segmentNo: 2, lineage: 'b', previousShotId: '1-1.1' },
    { id: '1-2.1', scene: '1-2', episode: 1, segmentNo: 3, lineage: 'c' },
    { id: '2-1.1', scene: '2-1', episode: 2, segmentNo: 1, lineage: 'd' }
  ] as never as import('../../src/shared/types.ts').ShotPlan[];
  // First pass: every scene's opening shot is generatable.
  assert.deepEqual(nextShotsPerScene(rows, new Set(['1-1.1', '1-2.1', '2-1.1'])), ['1-1.1', '1-2.1', '2-1.1']);
  // After 1-1.1 succeeded, its continuation becomes the pick for that scene.
  assert.deepEqual(nextShotsPerScene(rows, new Set(['1-1.2', '1-2.1', '2-1.1'])), ['1-1.2', '1-2.1', '2-1.1']);
  // Scenes with nothing generatable contribute nothing.
  assert.deepEqual(nextShotsPerScene(rows, new Set(['2-1.1'])), ['2-1.1']);
  assert.deepEqual([...selectionFor(rows, 'all')], ['1-1.1', '1-1.2', '1-2.1', '2-1.1']);
});
