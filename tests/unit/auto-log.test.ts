import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StudioRepository } from '../../src/storage/repository.ts';
import { parseActionArgs } from '../../src/host/args.ts';

test('自动制作日志：追加写入、跨实例可回溯读取', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jx-auto-log-'));
  try {
    const repo = new StudioRepository(dir);
    await repo.appendAutoLog({ at: 1, type: 'run_start', message: '开始全自动制作', spent: 0 });
    await repo.appendAutoLog({
      at: 2,
      type: 'batch_submitted',
      message: '自动提交 20 段',
      planRevision: 'rev-1',
      shotIds: ['1-1.1', '1-1.2'],
      totalPoints: 3980,
      spent: 3980
    });
    const list = await repo.readAutoLog();
    assert.equal(list.length, 2);
    assert.equal(list[1]!.shotIds?.[0], '1-1.1');
    assert.equal(list[1]!.totalPoints, 3980);
    const reopened = new StudioRepository(dir);
    assert.equal((await reopened.readAutoLog()).length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('auto_log 参数边界校验：类型/消息必填，数值非负', () => {
  const valid = parseActionArgs('auto_log', {
    type: 'batch_submitted',
    message: '提交批次',
    shotIds: ['1-1'],
    totalPoints: 4000,
    spent: 3000
  });
  assert.equal(valid.type, 'batch_submitted');
  assert.equal(valid.totalPoints, 4000);
  assert.throws(() => parseActionArgs('auto_log', { type: '', message: 'x' }), /type/);
  assert.throws(() => parseActionArgs('auto_log', { type: 'x', message: 'x', totalPoints: -1 }), /totalPoints/);
});
