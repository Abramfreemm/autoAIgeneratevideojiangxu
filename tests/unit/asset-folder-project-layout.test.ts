import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ensureReferenceAssetFolder,
  scanAssetFolder,
  uploadAssetFolderToLingju
} from '../../src/lingju/assets.ts';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);

test('scanAssetFolder recognizes the project layout 角色图/场景图/道具图/参考图', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jiangxu-project-layout-'));
  try {
    for (const folder of ['角色图', '场景图', '道具图', '参考图']) {
      await mkdir(join(root, folder), { recursive: true });
    }
    await writeFile(join(root, '角色图', '格雷.png'), PNG);
    await writeFile(join(root, '场景图', '黑水池.png'), PNG);
    await writeFile(join(root, '道具图', '机甲.png'), PNG);
    await writeFile(join(root, '参考图', '定妆.png'), PNG);
    await writeFile(join(root, '剧本.docx'), 'not an image');

    const scan = await scanAssetFolder(root, { defaultKind: 'reference' });
    const byName = new Map(scan.items.map((item) => [item.name, item.kind]));
    assert.equal(byName.get('格雷'), 'character');
    assert.equal(byName.get('黑水池'), 'scene');
    assert.equal(byName.get('机甲'), 'item');
    assert.equal(byName.get('定妆'), 'reference');

    // Selecting the 物品图 folder itself must still classify its files as item,
    // even when the uncategorized default is reference.
    const direct = await scanAssetFolder(join(root, '道具图'), { defaultKind: 'reference' });
    assert.ok(direct.items.length > 0);
    assert.ok(direct.items.every((item) => item.kind === 'item'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('ensureReferenceAssetFolder creates a sibling 参考图 folder once', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jiangxu-ref-folder-'));
  try {
    await mkdir(join(root, '角色图'), { recursive: true });
    const first = await ensureReferenceAssetFolder(join(root, '角色图'));
    assert.equal(first.created, true);
    assert.equal(first.folderPath, join(root, '参考图'));
    assert.equal((await stat(first.folderPath)).isDirectory(), true);

    const second = await ensureReferenceAssetFolder(join(root, '角色图'));
    assert.equal(second.created, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('uploading a project folder with defaultKind=reference creates 参考图 and routes uncategorized files to reference category', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jiangxu-ref-upload-'));
  try {
    await mkdir(join(root, '角色图'), { recursive: true });
    await writeFile(join(root, '角色图', '格雷.png'), PNG);
    await writeFile(join(root, '参考.png'), PNG);
    const sha = createHash('sha256').update(PNG).digest('hex');

    const submitted: Array<{ kind: string; name: string }> = [];
    const fakeClient = {
      async listAssetTasks() {
        return [];
      },
      async submitUploadedAsset(kind: string, _projectId: number, name: string) {
        submitted.push({ kind, name });
        return { taskId: 't1', raw: {} };
      }
    } as any;
    const fakeUploader = {
      async uploadFile() {
        return { url: 'https://qcdn-ai.lingjudongman.com/uploaded.png', sha256: sha };
      }
    } as any;

    const report = await uploadAssetFolderToLingju({
      client: fakeClient,
      uploader: fakeUploader,
      projectId: 9425,
      folderPath: root,
      defaultKind: 'reference',
      verifyListed: false
    });
    assert.equal(report.uploaded, 2);
    assert.equal((await stat(join(root, '参考图'))).isDirectory(), true);
    const byName = new Map(report.items.map((i) => [i.name, i.kind]));
    assert.equal(byName.get('格雷'), 'character');
    assert.equal(byName.get('参考'), 'reference');
    assert.ok(submitted.some((s) => s.kind === 'reference' && s.name === '参考'));
    assert.ok(report.warnings.some((w) => w.includes('自动创建本地参考图文件夹')));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
