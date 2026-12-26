import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { uploadSingleAssetToLingju } from '../../src/lingju/assets.ts';

test('uploadSingleAssetToLingju uploads a local image and registers it in the project asset library', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jiangxu-single-asset-'));
  try {
    const filePath = join(dir, '格雷.png');
    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    await writeFile(filePath, pngHeader);

    let submitted: any = null;
    const fakeUploader = {
      async uploadFile() {
        return { url: 'https://qcdn-ai.lingjudongman.com/aiVideoApi/202612/images/gra.png', sha256: 'x' };
      }
    } as any;
    const fakeClient = {
      async submitUploadedAsset(kind: string, projectId: number, name: string, url: string) {
        submitted = { kind, projectId, name, url };
        return { taskId: 'task-1', raw: {} };
      },
      async listAssetTasks() {
        return [{ name: '格雷', url: 'https://qcdn-ai.lingjudongman.com/aiVideoApi/202612/images/gra.png' }];
      }
    } as any;

    const result = await uploadSingleAssetToLingju({
      client: fakeClient,
      uploader: fakeUploader,
      projectId: 9425,
      filePath,
      kind: 'character',
      name: '格雷',
      verifyListed: true,
      verifyIntervalMs: 10,
      verifyTimeoutMs: 100
    });

    assert.equal(result.name, '格雷');
    assert.equal(result.kind, 'character');
    assert.equal(result.verified, true);
    assert.equal(result.taskId, 'task-1');
    assert.deepEqual(submitted, {
      kind: 'character',
      projectId: 9425,
      name: '格雷',
      url: 'https://qcdn-ai.lingjudongman.com/aiVideoApi/202612/images/gra.png'
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
