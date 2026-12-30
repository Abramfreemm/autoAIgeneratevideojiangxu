import test from 'node:test';
import assert from 'node:assert/strict';
import { parseActionArgs, type ActionName } from '../../src/host/args.ts';
import { registerStudioRpc } from '../../src/host/rpc.ts';
import type { StudioService } from '../../src/host/service.ts';
import { JiangxuError } from '../../src/shared/errors.ts';

test('入参校验：保留合法字段、丢弃未知字段，并拒绝错误类型和越界值', () => {
  const plan = parseActionArgs('build_plan', {
    script: '剧本.txt',
    mode: 'workbench',
    expectedRevision: null,
    previewOnly: true,
    maxSeconds: 30,
    episodeSelection: '1-3',
    extraField: 'dropped'
  });
  assert.equal(plan.script, '剧本.txt');
  assert.equal(plan.expectedRevision, null);
  assert.equal(plan.maxSeconds, 30);
  assert.equal('extraField' in plan, false);
  assert.deepEqual(
    parseActionArgs('build_plan', { script: 'a.txt', episodeSelection: [1, 3] }).episodeSelection,
    [1, 3]
  );

  const rejects = (action: ActionName, args: unknown, pattern: RegExp) =>
    assert.throws(
      () => parseActionArgs(action, args),
      (err: unknown) => err instanceof JiangxuError && err.code === 'INVALID_INPUT' && pattern.test(err.message)
    );

  rejects('build_plan', null, /对象/);
  rejects('build_plan', {}, /缺少参数 build_plan\.script/);
  rejects('build_plan', { script: '' }, /script/);
  rejects('build_plan', { script: 'a.txt', maxSeconds: '30' }, /maxSeconds/);
  rejects('build_plan', { script: 'a.txt', maxSeconds: 3 }, /maxSeconds/);
  rejects('build_plan', { script: 'a.txt', maxSeconds: 30.5 }, /maxSeconds/);
  rejects('build_plan', { script: 'a.txt', mode: 'turbo' }, /mode/);
  rejects('build_plan', { script: 'a.txt', expectedRevision: 12 }, /expectedRevision/);
});

test('入参校验：批处理、上传、归档和素材操作不接受错误形状', () => {
  const quote = parseActionArgs('quote_batch', { revision: 'r1', shotIds: ['1-1', '1-2'], projectId: 9625 });
  assert.deepEqual(quote.shotIds, ['1-1', '1-2']);
  const rejects = (action: ActionName, args: unknown, pattern: RegExp) =>
    assert.throws(
      () => parseActionArgs(action, args),
      (err: unknown) => err instanceof JiangxuError && err.code === 'INVALID_INPUT' && pattern.test(err.message)
    );

  rejects('quote_batch', { revision: 'r1', shotIds: '1-1', projectId: 9625 }, /shotIds/);
  rejects('quote_batch', { revision: 'r1', shotIds: [], projectId: 9625 }, /shotIds/);
  rejects('quote_batch', { revision: 'r1', shotIds: ['1-1'], projectId: 0 }, /projectId/);
  rejects('submit_batch', { token: 't', maxBudgetPoints: -1 }, /maxBudgetPoints/);
  rejects('direct_shots', { revision: 'r1', rows: [] }, /rows/);
  rejects('direct_shots', { revision: 'r1', rows: [{ id: '1-1', direction: 3 }] }, /rows\[0\]/);
  assert.deepEqual(
    parseActionArgs('direct_shots', { revision: 'r1', rows: [{ id: '1-1', direction: '新稿', other: 1 }] }).rows,
    [{ id: '1-1', direction: '新稿' }]
  );
  assert.equal(parseActionArgs('archive', { action: 'delete', id: 'a'.repeat(64) }).action, 'delete');
  rejects('clear_cloud_project', { projectId: 0 }, /projectId/);
  assert.equal(parseActionArgs('clear_cloud_project', { projectId: 9625 }).projectId, 9625);
  rejects('archive', { action: 'list', offset: -1 }, /offset/);
  rejects('upload_assets_from_folder', { folderPath: '资产', defaultKind: 'video' }, /defaultKind/);
  rejects('upload_assets_from_folder', { defaultKind: 'scene' }, /folderPath/);
  rejects('rename_upload_assets', { script: '剧本.txt' }, /digest/);
  rejects('rename_upload_assets', { digest: 'd1' }, /script/);
  rejects('auto_fill_blocked', { revision: 'r1', scope: 'all' }, /scope/);
  assert.equal(parseActionArgs('auto_fill_blocked', { revision: 'r1' }).revision, 'r1');
  assert.equal(parseActionArgs('preview_asset_naming', { script: '剧本.txt' }).script, '剧本.txt');
  rejects('download_videos', { requestIds: ['a', 'a'] }, /requestIds/);
  rejects('refresh_assets', { previewOnly: 'yes' }, /previewOnly/);
  rejects('bind_reference', { revision: 'r', shotId: '1-1', slotKey: '人物·甲', refKey: '', scope: 'world' }, /scope/);
  assert.equal(parseActionArgs('refresh_assets', { previewOnly: true, expectedProposal: 'p1' })?.previewOnly, true);
  assert.equal(parseActionArgs('preview_local_image', { localPath: '资产/甲.png' }).localPath, '资产/甲.png');
});

test('RPC 在调用服务前以 INVALID_INPUT 拒绝非法参数', async () => {
  const calls: string[] = [];
  const service = {
    recordError: async () => undefined,
    buildPlan: async () => {
      calls.push('buildPlan');
      return {};
    }
  } as unknown as StudioService;
  let handler!: (request: Request) => Promise<Response>;
  registerStudioRpc(
    {
      connection: {
        fetch: {
          register: (route) => {
            handler = route.fetch;
          }
        }
      },
      sessionController: { resolveAgent: async (id) => ({ agent: { session: { header: { id } } } }) }
    },
    service
  );
  const post = async (args: unknown) =>
    (
      await (
        await handler(
          new Request('https://example.invalid/api/jiangxu.studio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'client-request',
              method: 'jiangxu.studio',
              rpcId: 'r',
              payload: { sessionId: 's', action: 'build_plan', args }
            })
          })
        )
      ).json()
    ).result;

  const bad = await post({ script: '剧本.txt', maxSeconds: '30' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'INVALID_INPUT');
  assert.match(bad.error.message, /maxSeconds/);
  assert.equal(calls.length, 0);

  const good = await post({ script: '剧本.txt' });
  assert.equal(good.ok, true);
  assert.equal(calls.length, 1);
});

test('RPC home 动作无需工作区，直接返回首页数据', async () => {
  const calls: string[] = [];
  const service = {
    recordError: async () => undefined,
    getHome: async (sessionId: string) => {
      calls.push(sessionId);
      return { planningVersion: 2, recent: [], restored: [] };
    }
  } as unknown as StudioService;
  let handler!: (request: Request) => Promise<Response>;
  registerStudioRpc(
    {
      connection: {
        fetch: {
          register: (route) => {
            handler = route.fetch;
          }
        }
      },
      sessionController: { resolveAgent: async (id) => ({ agent: { session: { header: { id } } } }) }
    },
    service
  );
  const response = await (
    await handler(
      new Request('https://example.invalid/api/jiangxu.studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'client-request',
          method: 'jiangxu.studio',
          rpcId: 'h',
          payload: { sessionId: 's-home', action: 'home', args: {} }
        })
      })
    )
  ).json();
  assert.equal(response.result.ok, true);
  assert.deepEqual(calls, ['s-home']);
});
