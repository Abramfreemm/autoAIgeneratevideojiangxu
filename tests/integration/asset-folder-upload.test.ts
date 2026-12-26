import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { StudioService } from '../../src/host/service.ts';
import { LINGJU_SERVERS } from '../../src/shared/media-domains.ts';

const here = dirname(fileURLToPath(import.meta.url));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13, 73, 72, 68, 82])
]);

test('integration: upload_assets_from_folder uploads to project 9625 categories via StudioService', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'jiangxu-ws-'));
  const dataDir = await mkdtemp(join(tmpdir(), 'jiangxu-data-'));
  const assetFolder = await mkdtemp(join(tmpdir(), 'jiangxu-ext-assets-'));

  try {
    const modelsSnapshot = JSON.parse(await readFile(resolve(here, '../fixtures/models-live-snapshot.json'), 'utf8'));
    await mkdir(join(assetFolder, '人物'), { recursive: true });
    await mkdir(join(assetFolder, '场景'), { recursive: true });
    await mkdir(join(assetFolder, '道具'), { recursive: true });
    await mkdir(join(assetFolder, '参考'), { recursive: true });
    await writeFile(join(assetFolder, '人物', '林岚.png'), PNG_BYTES);
    await writeFile(join(assetFolder, '场景', '车站-夜.png'), PNG_BYTES);
    await writeFile(join(assetFolder, '道具', '信封.png'), PNG_BYTES);
    await writeFile(join(assetFolder, '参考', '截帧图1.png'), PNG_BYTES);

    const uploadedAssets: Array<{ kind: string; body: any }> = [];
    const assetLists: Record<string, any[]> = {
      character: [],
      scene: [],
      item: [],
      'reference-img': []
    };

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.hostname === 'upload.qiniup.com') {
        const form = init?.body as FormData;
        const key = typeof form?.get === 'function' ? String(form.get('key') ?? '') : '';
        return jsonResponse({ key, hash: 'fakehash' });
      }
      if (url.pathname === '/dshagent/user/info') {
        return jsonResponse({ code: 0, data: { id: 1799, points: 100, nickname: '未蓝' } });
      }
      if (url.pathname === '/api/common/scene/generateConfig') {
        return jsonResponse({ code: 0, data: modelsSnapshot });
      }
      if (url.pathname === '/api/common/getQiniuToken') {
        return jsonResponse({
          code: 0,
          data: {
            token: 'tok',
            key: 'prefix/',
            qiniu_url: 'https://qcdn-ai.lingjudongman.com',
            upload_url: 'https://upload.qiniup.com'
          }
        });
      }
      const submitMatch = /^\/api\/(character|scene|item|reference-img)\/submitTask$/.exec(url.pathname);
      if (submitMatch && method === 'POST') {
        const kind = submitMatch[1]!;
        const body = JSON.parse(String(init?.body ?? '{}'));
        uploadedAssets.push({ kind, body });
        assetLists[kind]!.push({
          id: 9000 + uploadedAssets.length,
          project_id: body.project_id,
          name: body.name,
          status: 1,
          url: body.img_url,
          created_at: '2026-12-22 12:00:00'
        });
        return jsonResponse({ code: 0, data: { id: 9000 + uploadedAssets.length } });
      }
      const listMatch = /^\/api\/(character|scene|item|reference-img)\/list$/.exec(url.pathname);
      if (listMatch && method === 'GET') {
        const kind = listMatch[1]!;
        const rows = assetLists[kind]!;
        return jsonResponse({ code: 0, data: { list: rows, total: rows.length } });
      }
      if (url.pathname === '/api/project/list') {
        return jsonResponse({
          code: 0,
          data: {
            list: [{ id: 9625, name: '荒年觉醒烟火系统，傻爹带仨娃吃香喝辣', workflow: 1, type: 1, style_type: 2 }],
            total: 1
          }
        });
      }
      throw new Error(`Unexpected fake endpoint: ${method} ${url.href}`);
    };

    const grantKey =
      'dsh-judian-tool-plugin/lingju-' +
      createHash('sha256').update(LINGJU_SERVERS.production.origin).digest('hex').slice(0, 24);
    const credentialStore = new Map<string, any>([
      [
        'dsh-judian-tool-plugin/server-selection',
        { kind: 'grant', payload: { routing: 'account-prefix-v1', server: 'production' } }
      ],
      [
        grantKey,
        {
          kind: 'grant',
          payload: {
            baseUrl: LINGJU_SERVERS.production.origin,
            auth_token: 'fake-token',
            accountId: '1799',
            accountName: '未蓝',
            status: 'connected',
            protocol: 'dshagent-v1'
          }
        }
      ]
    ]);

    const service = new StudioService({
      dataDir,
      credentials: {
        async readRecord(k) {
          return credentialStore.get(k);
        }
      },
      fetchImpl: fakeFetch,
      getWorkspaceDir: () => workspace
    });

    const draft = await service.uploadAssetFolder('sess-upload', {
      folderPath: assetFolder,
      projectId: 9625,
      dryRun: true
    });
    assert.ok(draft.scanDigest);
    await assert.rejects(
      service.uploadAssetFolder('sess-upload', { folderPath: assetFolder, projectId: 9625, expectedScanDigest: 'old' }),
      /重新扫描/
    );
    assert.equal(uploadedAssets.length, 0);
    const report = await service.uploadAssetFolder('sess-upload', {
      folderPath: assetFolder,
      projectId: 9625,
      expectedScanDigest: draft.scanDigest
    });

    assert.equal(report.total, 4);
    assert.equal(report.uploaded, 4);
    assert.equal(report.skipped, 0);
    assert.equal(report.failed, 0);
    assert.equal(uploadedAssets.length, 4);

    const byKind = new Map(uploadedAssets.map((u) => [u.kind, u.body]));
    assert.equal(byKind.get('character')?.scene, 2);
    assert.equal(byKind.get('character')?.source, 201);
    assert.equal(byKind.get('character')?.generate_method, 2);
    assert.equal(byKind.get('character')?.name, '林岚');
    assert.equal(byKind.get('scene')?.scene, 3);
    assert.equal(byKind.get('scene')?.source, 301);
    assert.equal(byKind.get('item')?.scene, 4);
    assert.equal(byKind.get('item')?.source, 401);
    assert.equal(byKind.get('reference-img')?.scene, 59);
    assert.equal(byKind.get('reference-img')?.source, 5901);
    assert.equal(byKind.get('reference-img')?.name, '截帧图1');
    assert.equal(byKind.get('character')?.project_id, 9625);
  } finally {
    await rm(workspace, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
    await rm(assetFolder, { recursive: true, force: true });
  }
});
