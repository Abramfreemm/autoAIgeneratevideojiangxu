import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { StudioService } from '../../src/host/service.ts';
import { registerStudioTools, type ToolRegistrationHost } from '../../src/host/tools.ts';
import { registerStudioRpc, type ConnectionFetchRegistry } from '../../src/host/rpc.ts';
import { sha256Hex } from '../../src/shared/crypto.ts';
import { createBatchQuote, syncOwnerJobs, type PipelineContext } from '../../src/lingju/pipeline.ts';
import { StudioRepository } from '../../src/storage/repository.ts';
import type { ProjectPlan, ShotPlan, VideoJobRecord } from '../../src/shared/types.ts';

async function temporary() {
  const dir = await mkdtemp(join(tmpdir(), 'jx-restore-'));
  const cleanup = async () => {
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()));
    await rm(dir, { recursive: true, force: true });
  };
  return { dir, cleanup };
}

test('RPC 与 Agent 共用精修、移除白模服务；精修批次失败时不丢掉上一版，也不暴露付费工具', async (t) => {
  const { dir, cleanup } = await temporary();
  t.after(cleanup);
  const service = new StudioService({
    dataDir: join(dir, 'state'),
    getWorkspaceDir: () => dir,
    fetchImpl: async () => {
      throw Error('offline');
    }
  });
  await writeFile(
    join(dir, '短剧.txt'),
    '1-1 客厅 内 日\n人物：小林\n小林：走吧。\n1-2 办公室 内 日\n人物：小王\n小王：知道了。'
  );
  const plan = await service.buildPlan('session', { script: '短剧.txt' });
  assert.equal(plan.shots.length, 2);
  type Tool = Parameters<ToolRegistrationHost['tools']['register']>[0];
  const tools = new Map<string, Tool>();
  registerStudioTools(
    {
      tools: {
        register: (def) => {
          tools.set(def.name, def);
        }
      }
    },
    service
  );
  assert.ok(![...tools.keys()].some((name) => /submit|quote/.test(name)));
  const call = (name: string, args: Record<string, unknown>) =>
    tools.get(name)!.execute(args, { agent: { session: { header: { id: 'session' } } } }) as Promise<any>;
  const offline = await call('jiangxu_status', {});
  assert.deepEqual(offline, JSON.parse(JSON.stringify(offline)));
  const read = await call('jiangxu_read', { shotIds: ['1-2'] });
  assert.equal(read.total, 1);
  assert.equal(read.rows[0].id, '1-2');
  const first = { id: '1-1', direction: '近景。小林：走吧。' };
  await assert.rejects(
    call('jiangxu_direct', { revision: read.revision, rows: [first, { id: '1-2', direction: '遗漏台词' }] }),
    /请按原顺序/
  );
  assert.equal((await service.getView('session')).plan?.revision, plan.revision);
  const saved = await call('jiangxu_direct', { revision: read.revision, rows: [first] });
  assert.equal((await service.readShots('session', {})).rows[0]?.direction, first.direction);
  await assert.rejects(call('jiangxu_direct', { revision: read.revision, rows: [first] }), /稿件已更新/);
  let handle!: (req: Request) => Promise<Response>;
  const ctx: ConnectionFetchRegistry = {
    sessionController: { resolveAgent: async (id) => ({ agent: { session: { header: { id } } } }) },
    connection: {
      fetch: {
        register: (route) => {
          handle = route.fetch;
        }
      }
    }
  };
  registerStudioRpc(ctx, service);
  const rpc = async (action: string, args: object) =>
    (
      await (
        await handle(
          new Request('https://test.invalid/api/jiangxu.studio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'client-request',
              method: 'jiangxu.studio',
              rpcId: 'r',
              payload: { sessionId: 'session', action, args }
            })
          })
        )
      ).json()
    ).result;
  assert.equal(
    (await rpc('blocking_plate', { action: 'remove', revision: saved.revision, shotId: first.id })).ok,
    true
  );
  const after = await call('jiangxu_read', {});
  const removed = await call('jiangxu_plate', { action: 'remove', revision: after.revision, shotId: first.id });
  assert.equal(removed.revision, after.revision);
  assert.equal((await rpc('preview_local_image', { localPath: '短剧.txt' })).ok, false);
  const error = await rpc('download_videos', { all: true });
  assert.equal(error.ok, false);
  await assert.rejects(call('jiangxu_download', { all: true }), /当前项目/);
});

test('平台拒绝批量报价不转逐条；跨批总积分不足时不出报价', async (t) => {
  const { dir, cleanup } = await temporary();
  t.after(cleanup);
  await writeFile(join(dir, 'a.txt'), 'test');
  let calls = 0,
    allowed = false;
  const ctx = {
    workspaceRoot: dir,
    ownerScope: 'scope',
    project: { id: 1 },
    repository: new StudioRepository(join(dir, 'data')),
    modelPool: [{ modelCode: 'demo', formConfig: [], promptMaxLength: 100 }],
    client: {
      estimateBatchCalculate: async (items: unknown[]) => {
        calls++;
        return { canSubmit: allowed, costPoints: items.map(() => 1), scopeCostPoints: [], currentPoints: 50 };
      }
    }
  } as unknown as PipelineContext;
  const shots = Array.from({ length: 51 }, (_, i) => ({
    id: String(i),
    episode: 1,
    segmentNo: i + 1,
    modelCode: 'demo',
    prompt: 'p',
    references: [],
    issues: [],
    modelParams: {}
  }));
  const plan = {
    mode: 'workbench',
    scriptName: 'a.txt',
    sourceDigest: sha256Hex('test'),
    ownerScope: 'scope',
    shots
  } as unknown as ProjectPlan;
  const batch = () =>
    createBatchQuote(
      ctx,
      plan,
      shots.map((s) => s.id)
    );
  await assert.rejects(batch(), /未允许提交/);
  assert.equal(calls, 1);
  allowed = true;
  await assert.rejects(batch(), /余额不足/);
  assert.equal(calls, 3);
});

test('不同版本不下载旧成片；续接下载失败返回错误且不会误判上传、解锁', async (t) => {
  const { dir, cleanup } = await temporary();
  t.after(cleanup);
  const repository = new StudioRepository(join(dir, 'data'));
  await mkdir(join(dir, 'out'));
  const job = {
    requestId: 'job1',
    ownerScope: 'scope',
    projectId: 1,
    shotId: '1-1.1',
    lineage: 'latest',
    status: 'succeeded',
    videoUrl: 'https://qcdn.818watch.com/x.mp4',
    taskId: '3',
    snippetId: 1
  } as VideoJobRecord;
  await repository.upsertJob(job);
  const ctx = {
    workspaceRoot: dir,
    ownerScope: 'scope',
    project: { id: 1 },
    repository,
    client: { listClipVideos: async () => ({ items: [{ id: '3', status: 1, url: job.videoUrl }] }) }
  } as unknown as PipelineContext;
  const next = { id: '1-1.2', previousShotId: job.shotId, previousLineage: 'old' } as ShotPlan;
  const plan = { mode: 'workbench', ownerScope: 'scope', shots: [next] } as ProjectPlan;
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return new Response('error', { status: 503 });
  };
  await syncOwnerJobs(ctx, { plan, downloadVideos: true, fetchImpl });
  assert.equal(calls, 0);
  next.previousLineage = job.lineage;
  const report = await syncOwnerJobs(ctx, { plan, downloadVideos: true, fetchImpl });
  // One CDN avinfo attempt, then the full-download fallback when the CDN route fails.
  assert.equal(calls, 2);
  assert.match(report.errors[0]!, /提帧失败/);
  assert.equal(report.extractedTails.length, 0);
  assert.equal(repository.getTailFramesMap().size, 0);
  assert.equal(job.tailFrameAssetUrl, undefined);
});

test('提交回执丢失任务号时，按同名新任务与提交时间窗口自动对账并恢复成功', async (t) => {
  const { dir, cleanup } = await temporary();
  t.after(cleanup);
  const repository = new StudioRepository(join(dir, 'data'));
  const oldJob = {
    requestId: 'old',
    ownerScope: 'scope',
    projectId: 1,
    shotId: '2-1.1',
    lineage: 'old',
    status: 'succeeded',
    taskId: '5818018',
    snippetId: 2,
    taskName: '2-1.1',
    createdAt: Date.parse('2026-12-28T09:59:36')
  } as VideoJobRecord;
  const job = {
    requestId: 'unknown',
    ownerScope: 'scope',
    projectId: 1,
    shotId: '2-1.1',
    lineage: 'new',
    status: 'submission_unknown',
    snippetId: 2,
    taskName: '2-1.1',
    createdAt: Date.parse('2026-12-29T08:56:52'),
    updatedAt: Date.parse('2026-12-29T08:56:52')
  } as VideoJobRecord;
  await repository.upsertJob(oldJob);
  await repository.upsertJob(job);
  const ctx = {
    workspaceRoot: dir,
    ownerScope: 'scope',
    project: { id: 1 },
    repository,
    client: {
      listClipVideos: async () => ({
        items: [
          {
            id: '5818018',
            name: '2-1.1',
            status: 1,
            url: 'https://cdn.test/old.mp4',
            createdAt: '2026-12-28 09:59:36'
          },
          { id: '5834624', name: '2-1.1', status: 1, url: 'https://cdn.test/new.mp4', createdAt: '2026-12-29 08:56:52' }
        ]
      }),
      getTaskDetail: async () => ({ url: 'https://cdn.test/new.mp4' })
    }
  } as unknown as PipelineContext;
  const result = await syncOwnerJobs(ctx, { pollOnly: true });
  assert.equal(result.errors.length, 0);
  const saved = repository.listJobsByOwner('scope').find((item) => item.requestId === 'unknown')!;
  assert.equal(saved.taskId, '5834624');
  assert.equal(saved.status, 'succeeded');
  assert.equal(saved.videoUrl, 'https://cdn.test/new.mp4');
});
