import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioService } from '../../src/host/service.ts';
import { registerStudioTools, type ToolRegistrationHost } from '../../src/host/tools.ts';
import { LINGJU_SERVERS } from '../../src/shared/media-domains.ts';

const here = dirname(fileURLToPath(import.meta.url));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

test('end-to-end workbench pipeline: plan -> quote -> submit -> sync with fake Lingju server', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'jiangxu-ws-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'jiangxu-data-'));
  try {
    const modelsSnapshot = JSON.parse(await readFile(resolve(here, '../fixtures/models-live-snapshot.json'), 'utf8'));

    await writeFile(
      join(workspace, '剧本.txt'),
      [
        '第1集 迟到的信',
        '1-1 车站 内 夜',
        '人物：林岚、周远',
        '△ 林岚把信封压在长椅上。',
        '林岚：末班车已经开走了。',
        '周远：因为你落下的这封信。'
      ].join('\n'),
      'utf8'
    );
    await mkdir(join(workspace, '资产', '道具'), { recursive: true });
    const fakePng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from([0, 0, 0, 13])
    ]);
    await writeFile(join(workspace, '资产', '道具', '信封.png'), fakePng);

    let userId = 1001;
    let mediaRequests = 0;
    let submitCount = 0;
    let taskPollCount = 0;
    let clipListCount = 0;
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.hostname === 'upload.qiniup.com') {
        const form = init?.body as FormData;
        const key = typeof form?.get === 'function' ? String(form.get('key') ?? '') : '';
        return jsonResponse({ key, hash: 'fakehash' });
      }
      if (url.pathname === '/dshagent/user/info') {
        return jsonResponse({ code: 0, data: { id: userId, points: 500, nickname: '测试账号' } });
      }
      if (url.hostname === 'qcdn-ai.lingjudongman.com' && url.pathname.endsWith('/out.mp4')) {
        mediaRequests++;
        return new Response(Buffer.from('000000186674797069736f6d0000000069736f6d6d703431', 'hex'));
      }
      if (url.pathname === '/api/project/list') {
        return jsonResponse({
          code: 0,
          data: {
            list: [
              {
                id: 9777,
                name: '另一项目',
                workflow: 1,
                type: 1,
                style_type: 2
              },
              {
                id: 9594,
                name: '测试短剧',
                workflow: 1,
                type: 1,
                style_type: 2,
                updated_at: '2026-12-21 22:22:44',
                project_stat: { img_num: 4, video_num: 0 }
              }
            ],
            total: 1
          }
        });
      }
      if (url.pathname === '/api/common/scene/generateConfig') {
        return jsonResponse({ code: 0, data: modelsSnapshot });
      }
      if (url.pathname === '/api/character/list') {
        return jsonResponse({
          code: 0,
          data: {
            list: [
              {
                id: 1,
                project_id: 9594,
                name: '林岚',
                status: 1,
                url: 'https://qcdn-ai.lingjudongman.com/aiVideoApi/202612/images/linlan.png',
                created_at: '2026-12-21 10:00:00'
              },
              {
                id: 2,
                project_id: 9594,
                name: '周远',
                status: 1,
                url: 'https://qcdn-ai.lingjudongman.com/aiVideoApi/202612/images/zhouyuan.png',
                created_at: '2026-12-21 10:00:00'
              }
            ],
            total: 2
          }
        });
      }
      if (url.pathname === '/api/scene/list') {
        return jsonResponse({
          code: 0,
          data: {
            list: [
              {
                id: 10,
                project_id: 9594,
                name: '车站内夜',
                status: 1,
                url: 'https://qcdn-ai.lingjudongman.com/aiVideoApi/202612/images/station.png',
                created_at: '2026-12-21 10:00:00'
              }
            ],
            total: 1
          }
        });
      }
      if (url.pathname === '/api/item/list' || url.pathname === '/api/reference-img/list') {
        return jsonResponse({ code: 0, data: { list: [], total: 0 } });
      }
      if (url.pathname === '/api/snippet/list') {
        return jsonResponse({ code: 0, data: { list: [], total: 0 } });
      }
      if (url.pathname === '/api/snippet/add') {
        return jsonResponse({ code: 0, data: { id: 555, name: '匠序自动制作-testowner', remark: 'jiangxu:abc' } });
      }
      if (url.pathname === '/api/common/getQiniuToken') {
        return jsonResponse({
          code: 0,
          data: {
            token: 'upload-token',
            key: 'prefix/',
            qiniu_url: 'https://qcdn-ai.lingjudongman.com',
            upload_url: 'https://upload.qiniup.com'
          }
        });
      }
      if (url.pathname === '/api/common/points/batchCalculate' && method === 'POST') {
        return jsonResponse({
          code: 0,
          data: {
            cost_points: [72],
            scope_cost_points: [[72, 72]],
            can_submit: true,
            current_points: 500
          }
        });
      }
      if (url.pathname === '/api/clip/submitTask' && method === 'POST') {
        submitCount++;
        return jsonResponse({ code: 0, data: { task_id: 9000 + submitCount } });
      }
      if (url.pathname === '/api/task/detail') {
        taskPollCount++;
        return jsonResponse({
          code: 0,
          data: {
            id: 9001,
            project_id: 9594,
            name: '1-1',
            status: 'succeeded',
            url: 'https://qcdn-ai.lingjudongman.com/ai_video/2026/12/21/out.mp4',
            post_params: { snippet_id: 555 }
          }
        });
      }
      if (url.pathname === '/api/clip/list') {
        clipListCount++;
        return jsonResponse({
          code: 0,
          data: {
            list: [
              {
                id: 9001,
                name: '1-1',
                status: 1,
                url: 'https://qcdn-ai.lingjudongman.com/ai_video/2026/12/21/out.mp4',
                model_code: 'happywan-mv',
                created_at: '2026-12-21 10:00:00'
              }
            ],
            total: 1
          }
        });
      }
      throw new Error(`Unexpected fake fetch endpoint: ${method} ${url.href}`);
    };

    const ownerStore = new Map<string, any>([
      [
        'dsh-judian-tool-plugin/server-selection',
        { kind: 'grant', payload: { routing: 'account-prefix-v1', server: 'production' } }
      ],
      [
        'dsh-judian-tool-plugin/lingju-' +
          (await import('node:crypto'))
            .createHash('sha256')
            .update(LINGJU_SERVERS.production.origin)
            .digest('hex')
            .slice(0, 24),
        {
          kind: 'grant',
          payload: {
            baseUrl: LINGJU_SERVERS.production.origin,
            auth_token: 'fake-token',
            accountId: '1001',
            accountName: '测试账号',
            status: 'connected',
            protocol: 'dshagent-v1'
          }
        }
      ]
    ]);

    const service = new StudioService({
      dataDir,
      credentials: {
        async readRecord(k: string) {
          return ownerStore.get(k);
        }
      },
      fetchImpl: fakeFetch,
      getWorkspaceDir: () => workspace
    });

    const plan = await service.buildPlan('sess-1', {
      script: '剧本.txt',
      mode: 'workbench',
      projectId: 9594,
      modelCode: 'happywan-mv',
      resolution: '480p',
      aspectRatio: '9:16',
      maxSeconds: 30
    });

    // Rhythm rules: the 3-line scene (1 action + 2 dialogue lines) becomes two tight shots.
    assert.equal(plan.shots.length, 2);
    for (const item of plan.shots) {
      assert.ok(item.estimatedSeconds <= 5, `shot too long: ${item.estimatedSeconds}s`);
      assert.ok(item.duration <= 6, `model duration too long: ${item.duration}s`);
      const dialogues = item.beats.filter((b) => /^[^△▲：:]{1,30}[：:]/.test(b.text));
      const actions = item.beats.filter((b) => !/^[^△▲：:]{1,30}[：:]/.test(b.text));
      assert.ok(dialogues.length <= 1 && actions.length <= 1);
    }
    const shot = plan.shots[0]!;
    assert.equal(shot.issues.length, 0, `Unexpected issues: ${JSON.stringify(shot.issues)}`);
    assert.equal(shot.modelCode, 'happywan-mv');

    await assert.rejects(service.selectProject('sess-1', { projectId: 9777 }), /读取最新稿并确认/);
    await assert.rejects(
      service.selectProject('sess-1', { projectId: 9777, replaceRevision: 'stale' }),
      /读取最新稿并确认/
    );
    assert.equal((await service.getView('sess-1')).plan?.revision, plan.revision);
    // The project shelf exposes only summaries for the active account, never the full script or image URLs.
    const shelf = (await service.getView('sess-1', dataDir)).recent;
    assert.deepEqual(shelf, [{ path: workspace, projectId: 9594, script: '剧本.txt', shots: 2 }]);
    assert.deepEqual((await service.getView('sess-1', workspace)).recent, []);
    // Restored workspace must be reviewed even if the user edits text or a new session opens.
    await writeFile(
      join(dataDir, 'recovered.v1.json'),
      JSON.stringify({
        version: 1,
        items: [
          {
            path: workspace,
            projectId: 9594,
            name: '测试短剧',
            ownerScope: plan.ownerScope,
            restoredRevision: 'original-revision'
          }
        ]
      })
    );
    const audit = await service.inspectAssets('sess-1', { online: true });
    assert.equal(audit.local.item, 1);
    assert.equal(audit.cloud.character, 2);
    assert.equal(audit.staleCloudCount, 0);
    assert.equal((await service.queuePreview('sess-1', {})).next.length, 0);
    const tools = new Map<string, Parameters<ToolRegistrationHost['tools']['register']>[0]>();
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
    const queueResult = await tools
      .get('jiangxu_queue')!
      .execute({}, { agent: { session: { header: { id: 'sess-1' } } } });
    assert.deepEqual(
      queueResult,
      JSON.parse(JSON.stringify(queueResult)),
      'DSH expects lossless JSON including optional queue fields'
    );
    await assert.rejects(service.refreshAssets('sess-1', { revision: plan.revision }), /明确确认/);
    await assert.rejects(
      service.quoteBatch('sess-1', { revision: plan.revision, shotIds: [shot.id], projectId: 9594 }),
      /迁移|历史图库/
    );
    await assert.rejects(service.uploadAssetFolder('sess-1', { folderPath: '资产', projectId: 777 }), /绑定项目不同/);
    const proposed = await service.refreshAssets('sess-1', { revision: plan.revision, previewOnly: true });
    assert.equal((await service.getView('sess-1')).plan?.revision, plan.revision);
    await assert.rejects(
      service.refreshAssets('sess-1', { revision: plan.revision, acknowledgeRestore: true }),
      /预览/
    );
    const refreshed = await service.refreshAssets('sess-1', {
      revision: plan.revision,
      acknowledgeRestore: true,
      expectedProposal: proposed.plan!.revision
    });
    assert.equal(refreshed.plan?.shots[0]?.lineage, shot.lineage);
    assert.equal((await service.queuePreview('sess-1', {})).next[0], shot.id);
    const liveRevision = refreshed.plan!.revision;
    const quote = await service.quoteBatch('sess-1', {
      revision: liveRevision,
      shotIds: [shot.id],
      projectId: 9594
    });
    assert.equal(quote.items.length, 1);
    assert.equal(quote.totalPoints, 72);
    await assert.rejects(
      service.quoteBatch('sess-1', { revision: plan.revision, shotIds: [shot.id], projectId: 9594 }),
      /稿件已更新/
    );

    await assert.rejects(
      () =>
        service.submitBatch('sess-1', {
          token: quote.token,
          maxBudgetPoints: 50
        }),
      /预算/
    );

    const switched = await service.quoteBatch('sess-1', {
      revision: liveRevision,
      shotIds: [shot.id],
      projectId: 9594
    });
    userId = 2002;
    await assert.rejects(service.submitBatch('sess-1', { token: switched.token, maxBudgetPoints: 72 }), /账号.*切换/);
    assert.equal(submitCount, 0);
    userId = 1001;
    assert.equal(quote.currentPoints, 500);
    assert.match(
      (await service.previewLocalImage('sess-1', { localPath: '资产/道具/信封.png' })).dataUri,
      /^data:image\/png;base64,/
    );
    await assert.rejects(service.previewLocalImage('sess-1', { localPath: '剧本.txt' }), /已绑定/);
    // Use a fresh one-time quote after switching back.
    const quote2 = await service.quoteBatch('sess-1', {
      revision: liveRevision,
      shotIds: [shot.id],
      projectId: 9594
    });

    const submitResult = await service.submitBatch('sess-1', {
      token: quote2.token,
      maxBudgetPoints: 72
    });
    assert.equal(submitResult.submitted.length, 1);
    assert.equal(submitResult.submitted[0]!.status, 'pending');
    assert.equal(submitResult.submitted[0]!.taskId, '9001');
    assert.equal(submitCount, 1);

    const polled = await service.syncReport('sess-1', { pollOnly: true, downloadVideos: true, projectId: 9594 });
    assert.equal(polled.extractedTails.length, 0);
    assert.equal(polled.jobs[0]!.status, 'succeeded');
    assert.equal(mediaRequests, 0);
    const req = polled.jobs[0]!.requestId;
    await assert.rejects(service.downloadVideos('sess-1', { projectId: 9595, requestIds: [req] }), /核对当前项目/);
    await assert.rejects(service.downloadVideos('sess-1', {}), /选择下载/);
    const report = await service.downloadVideos('sess-1', { requestIds: [req] });
    assert.equal(report.downloaded, 1);
    assert.equal((await service.downloadVideos('sess-1', { all: true })).skipped, 1);
    assert.equal(mediaRequests, 1);
    assert.equal(submitCount, 1);
    const synced = await service.syncJobs('sess-1', { downloadVideos: false });
    assert.equal(synced.length, 1);
    assert.equal(synced[0]!.status, 'succeeded');
    assert.equal(synced[0]!.videoUrl, 'https://qcdn-ai.lingjudongman.com/ai_video/2026/12/21/out.mp4');
    assert.ok(clipListCount >= 1);
  } finally {
    await rm(workspace, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
