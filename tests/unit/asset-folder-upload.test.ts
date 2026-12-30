import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanAssetFolder, uploadAssetFolderToLingju, inferAssetKind } from '../../src/lingju/assets.ts';
import { LingjuClient } from '../../src/lingju/client.ts';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const PNG_BYTES = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13, 73, 72, 68, 82])
]);

const JPEG_BYTES = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 0)]);

test('inferAssetKind supports Chinese/English kind folders and filename prefixes', () => {
  assert.equal(inferAssetKind('人物/林岚｜黑衣.png').kind, 'character');
  assert.deepEqual(inferAssetKind('角色/周远.png'), { kind: 'character', stem: '周远' });
  assert.equal(inferAssetKind('场景/住院部病房-夜.png').kind, 'scene');
  assert.equal(inferAssetKind('道具/信封.png').kind, 'item');
  assert.equal(inferAssetKind('参考图/截图102.png').kind, 'reference');
  assert.deepEqual(inferAssetKind('场景-车站内夜.png'), { kind: 'scene', stem: '车站内夜' });
});

test('scanAssetFolder reads nested folders and validates image magic bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jiangxu-assets-'));
  try {
    await mkdir(join(dir, '人物'), { recursive: true });
    await mkdir(join(dir, '场景'), { recursive: true });
    await mkdir(join(dir, '道具'), { recursive: true });
    await mkdir(join(dir, '参考'), { recursive: true });

    await writeFile(join(dir, '人物', '林岚｜黑衣.png'), PNG_BYTES);
    await writeFile(join(dir, '场景', '住院部病房-夜.jpg'), JPEG_BYTES);
    await writeFile(join(dir, '道具', '信封.png'), PNG_BYTES);
    await writeFile(join(dir, '参考', '截帧图.png'), PNG_BYTES);
    await writeFile(join(dir, '人物', 'not-image.png'), Buffer.from('plain text placeholder'));

    const scan = await scanAssetFolder(dir);
    assert.equal(scan.items.length, 4);
    assert.equal(scan.items.find((i) => i.name === '林岚｜黑衣')?.kind, 'character');
    assert.equal(scan.items.find((i) => i.name === '住院部病房-夜')?.kind, 'scene');
    assert.equal(scan.items.find((i) => i.name === '信封')?.kind, 'item');
    assert.equal(scan.items.find((i) => i.name === '截帧图')?.kind, 'reference');
    assert.ok(scan.warnings.some((w) => w.includes('非有效图片')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('LingjuClient.submitUploadedAsset sends official upload payload for each category', async () => {
  const requests: Array<{ url: string; method: string; body: any }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    requests.push({
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: init?.body ? JSON.parse(String(init.body)) : null
    });
    return new Response(JSON.stringify({ code: 0, data: { id: 1001 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };
  const client = new LingjuClient({
    baseUrl: 'https://judian.lingjudongman.com',
    token: 't',
    fetchImpl: fakeFetch
  });

  const expected: Array<{
    kind: 'character' | 'scene' | 'item' | 'reference';
    endpoint: string;
    scene: number;
    source: number;
  }> = [
    { kind: 'character', endpoint: 'character', scene: 2, source: 201 },
    { kind: 'scene', endpoint: 'scene', scene: 3, source: 301 },
    { kind: 'item', endpoint: 'item', scene: 4, source: 401 },
    { kind: 'reference', endpoint: 'reference-img', scene: 59, source: 5901 }
  ];

  for (const item of expected) {
    const res = await client.submitUploadedAsset(
      item.kind,
      9625,
      '测试名称',
      'https://qcdn-ai.lingjudongman.com/test.png'
    );
    assert.equal(res.taskId, '1001');
    const req = requests.find((r) => r.url.includes(`/api/${item.endpoint}/submitTask`));
    assert.ok(req, `missing submitTask for ${item.kind}`);
    assert.equal(req!.method, 'POST');
    assert.equal(req!.body.project_id, 9625);
    assert.equal(req!.body.name, '测试名称');
    assert.equal(req!.body.img_url, 'https://qcdn-ai.lingjudongman.com/test.png');
    assert.equal(req!.body.scene, item.scene);
    assert.equal(req!.body.source, item.source);
    assert.equal(req!.body.generate_method, 2);
  }
});

test('uploadAssetFolderToLingju uploads, classifies, and skips existing same-name assets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jiangxu-assets-up-'));
  try {
    await mkdir(join(dir, '人物'), { recursive: true });
    await mkdir(join(dir, '场景'), { recursive: true });
    await writeFile(join(dir, '人物', '林岚.png'), PNG_BYTES);
    await writeFile(join(dir, '场景', '车站-夜.png'), PNG_BYTES);

    const submitted: Array<{ kind: string; name: string; url: string }> = [];
    const uploadedPaths: string[] = [];
    const fakeClient: any = {
      async listAssetTasks(kind: string) {
        if (kind === 'character') return [{ name: '林岚', url: 'https://qcdn-ai.lingjudongman.com/existing.png' }];
        return [];
      },
      async submitUploadedAsset(kind: string, _projectId: number, name: string, url: string) {
        submitted.push({ kind, name, url });
        return { taskId: 'task-' + name, raw: {} };
      }
    };
    const fakeUploader: any = {
      async uploadFile(filePath: string) {
        uploadedPaths.push(filePath);
        const bytes = await readFile(filePath);
        return {
          url: `https://qcdn-ai.lingjudongman.com/uploaded-${uploadedPaths.length}.png`,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          bytes: bytes.length,
          mime: 'image/png'
        };
      }
    };

    const progress: Array<{ index: number; total: number; name: string }> = [];
    const report = await uploadAssetFolderToLingju({
      client: fakeClient,
      uploader: fakeUploader,
      projectId: 9625,
      folderPath: dir,
      verifyListed: false,
      onProgressDetail: (item) => progress.push({ index: item.index, total: item.total, name: item.name })
    });
    assert.equal(report.total, 2);
    assert.equal(report.skipped, 1);
    assert.equal(report.uploaded, 1);
    assert.equal(report.failed, 0);
    assert.equal(submitted.length, 1);
    assert.equal(submitted[0]!.kind, 'scene');
    assert.equal(submitted[0]!.name, '车站-夜');
    assert.deepEqual(
      progress.map((item) => [item.index, item.total]),
      [
        [1, 2],
        [2, 2]
      ]
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
