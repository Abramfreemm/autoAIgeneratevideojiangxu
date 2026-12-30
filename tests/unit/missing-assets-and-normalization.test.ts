import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchAssetSlot, normalizeEntityKey } from '../../src/core/asset-matcher.ts';
import { buildProjectPlan } from '../../src/core/planner.ts';
import { PromptTemplateRegistry } from '../../src/core/templates.ts';
import { normalizeVideoModelsCatalog } from '../../src/core/model-resolver.ts';

const here = dirname(fileURLToPath(import.meta.url));

const baseCtx = {
  sceneId: '1-1',
  shotId: '1-1',
  timeOfDay: '日',
  movementText: '',
  allActorsInShot: [],
  manualBindings: {},
  characterMemory: new Map(),
  colors: {}
};

test('只剩带场号的反向时段图时不误配；可选同一时段别名', () => {
  const scene = {
    id: 'day',
    kind: 'scene' as const,
    source: 'cloud' as const,
    label: '客厅-日',
    baseName: '客厅',
    state: '日',
    sceneTags: ['1-1'],
    refKey: 'day',
    digest: 'd'
  };
  assert.equal(matchAssetSlot('scene', '客厅', [scene], { ...baseCtx, timeOfDay: '夜' }).issue?.code, 'MISSING_ASSET');
  assert.equal(
    matchAssetSlot('scene', '客厅', [{ ...scene, state: '白天', sceneTags: [] }], baseCtx).reference.assetId,
    'day'
  );
});

test('character matching tolerates spacing and punctuation differences', () => {
  const catalog: any[] = [
    {
      id: '1',
      kind: 'character',
      source: 'cloud',
      label: '南城09号队员',
      baseName: '南城09号队员',
      state: '',
      sceneTags: [],
      url: 'https://qcdn-ai.lingjudongman.com/a.png',
      refKey: 'a',
      digest: 'd'
    }
  ];
  const res = matchAssetSlot('character', '南城 09 号队员', catalog, baseCtx);
  assert.equal(res.issue, undefined);
  assert.equal(res.reference.assetId, '1');
  assert.equal(normalizeEntityKey('南城 09 号队员'), normalizeEntityKey('南城09号队员'));
});

test('character matching falls back to numbered variants and exposes choices', () => {
  const catalog: any[] = ['北岸队员甲', '北岸队员乙', '北岸队员丙'].map((name, i) => ({
    id: String(i + 1),
    kind: 'character',
    source: 'cloud',
    label: name,
    baseName: name,
    state: '',
    sceneTags: [],
    url: `https://qcdn-ai.lingjudongman.com/${i}.png`,
    refKey: `choice-${i}`,
    digest: `d${i}`
  }));
  const res = matchAssetSlot('character', '北岸队员', catalog, baseCtx);
  assert.equal(res.issue?.code, 'AMBIGUOUS_ASSET');
  assert.equal(res.reference.choices.length, 3);
});

test('allowMissingAssets lets shots with missing references proceed as warnings', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'jiangxu-missing-'));
  try {
    await writeFile(
      join(workspace, '缺图测试.txt'),
      ['1-1 房间 内 日', '人物：缺失角色', '△ 缺失角色坐下。', '缺失角色：这是测试台词。'].join('\n'),
      'utf8'
    );
    const modelsSnap = JSON.parse(await readFile(resolve(here, '../fixtures/models-live-snapshot.json'), 'utf8'));
    const modelPool = normalizeVideoModelsCatalog(modelsSnap, 6);
    const templates = await PromptTemplateRegistry.loadDefault();
    const base = {
      workspaceRoot: workspace,
      ownerScope: 'owner-test',
      selectedProject: {
        id: 9425,
        name: '测试项目',
        workflow: 1,
        type: 5,
        styleType: 2,
        workbenchUrl: 'https://judian.lingjudongman.com/spa/home'
      },
      cloudAssets: [
        {
          id: 'scene-1',
          kind: 'scene' as const,
          source: 'cloud' as const,
          label: '房间-日',
          baseName: '房间',
          state: '日',
          sceneTags: [],
          url: 'https://qcdn-ai.lingjudongman.com/room.png',
          refKey: 'scene-1',
          digest: 'scene-digest',
          projectId: 9425
        }
      ],
      cloudSyncNotes: [],
      modelPool,
      templates
    };
    const options = {
      script: '缺图测试.txt',
      mode: 'workbench' as const,
      templateId: 'realistic-cn-vertical',
      modelCode: 'happywan-mv',
      aspectRatio: '9:16',
      resolution: '480p',
      maxSeconds: 30
    };

    const strictPlan = await buildProjectPlan({ ...base, options });
    assert.ok(strictPlan.shots[0]!.issues.some((i) => i.severity === 'error' && i.code === 'MISSING_ASSET'));

    const tolerantPlan = await buildProjectPlan({ ...base, options: { ...options, allowMissingAssets: true } });
    assert.ok(
      !tolerantPlan.shots[0]!.issues.some((i) => i.severity === 'error'),
      JSON.stringify(tolerantPlan.shots[0]!.issues)
    );
    assert.ok(tolerantPlan.shots[0]!.issues.some((i) => i.severity === 'warning' && i.code === 'MISSING_ASSET'));
    assert.equal(tolerantPlan.shots[0]!.references.length, 1);
    assert.ok(tolerantPlan.shots[0]!.references.every((r) => r.kind === 'scene'));
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

test('换图重建可复用已扫描本地图库，不再重新读取磁盘资产', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'jiangxu-reuse-'));
  try {
    await writeFile(join(workspace, '复用测试.txt'), ['1-1 房间 内 日', '人物：甲', '甲：你好。'].join('\n'), 'utf8');
    const templates = await PromptTemplateRegistry.loadDefault();
    const local = {
      id: 'local:cached',
      kind: 'scene' as const,
      source: 'local' as const,
      label: '房间 日',
      baseName: '房间',
      state: '日',
      sceneTags: [],
      localPath: '场景/房间.png',
      refKey: '场景/房间.png',
      digest: 'cached-digest'
    };
    const base = {
      workspaceRoot: workspace,
      ownerScope: 'owner-test',
      options: { script: '复用测试.txt', mode: 'workbench' as const, templateId: 'realistic-cn-vertical' },
      cloudAssets: [],
      cloudSyncNotes: [],
      modelPool: [],
      templates
    };
    const reused = await buildProjectPlan({ ...base, localAssets: [local] });
    assert.ok(reused.assetsCatalog.some((a) => a.refKey === local.refKey && a.digest === local.digest));
    const scanned = await buildProjectPlan(base);
    assert.ok(!scanned.assetsCatalog.some((a) => a.refKey === local.refKey));
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
