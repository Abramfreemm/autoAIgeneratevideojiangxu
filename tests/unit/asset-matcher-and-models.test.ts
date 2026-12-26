import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeCloudAsset, parseAssetLabel, matchAssetSlot } from '../../src/core/asset-matcher.ts';
import {
  buildValidatedModelParams,
  normalizeVideoModelsCatalog,
  requiresLingmengBinding,
  lingmengBindType
} from '../../src/core/model-resolver.ts';
import { compileShotPrompt } from '../../src/core/prompt-compiler.ts';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = async (name: string) => JSON.parse(await readFile(resolve(here, '../fixtures', name), 'utf8'));

test('parseAssetLabel strips episode/scene suffixes from real Lingju online asset names', () => {
  const cecilia = parseAssetLabel('塞西莉亚 16-2、17-1、18-1、19-1、20-1');
  assert.equal(cecilia.baseName, '塞西莉亚');
  assert.deepEqual(cecilia.sceneTags, ['16-2', '17-1', '18-1', '19-1', '20-1']);

  const sio = parseAssetLabel('西奥 31-2');
  assert.equal(sio.baseName, '西奥');
  assert.deepEqual(sio.sceneTags, ['31-2']);

  const scene = parseAssetLabel('住院部楼下落客区-日');
  assert.equal(scene.baseName, '住院部楼下落客区');
  assert.equal(scene.state, '日');

  const arena = parseAssetLabel('穹顶赛场·矩阵擂台-日', 'scene');
  assert.equal(arena.baseName, '穹顶赛场·矩阵擂台');
  assert.equal(arena.state, '日');

  const costume = parseAssetLabel('赵父·灰夹克');
  assert.equal(costume.baseName, '赵父');
  assert.equal(costume.state, '灰夹克');
});

test('matchAssetSlot resolves real online scene-tagged character and time-tagged scene', async () => {
  const assets = await fixture('assets-live-snapshot.json');
  const catalog = [
    normalizeCloudAsset('character', assets[0], 9594),
    normalizeCloudAsset('character', assets[1], 9594),
    normalizeCloudAsset('scene', assets[2], 9595),
    normalizeCloudAsset('scene', assets[3], 9595)
  ].filter(Boolean) as any[];

  const ctx = {
    sceneId: '17-1',
    shotId: '17-1',
    timeOfDay: '夜',
    movementText: '△ 塞西莉亚走进来。',
    allActorsInShot: ['塞西莉亚'],
    manualBindings: {},
    characterMemory: new Map(),
    colors: { 塞西莉亚: '#E31525' }
  };
  const charRes = matchAssetSlot('character', '塞西莉亚', catalog, ctx);
  assert.equal(charRes.issue, undefined);
  assert.equal(charRes.reference.assetId, '5747837');
  assert.equal(charRes.reference.confidence, 'normalized');
  assert.equal(charRes.reference.digest?.length, 64);

  const sceneRes = matchAssetSlot('scene', '住院部病房', catalog, { ...ctx, movementText: '' });
  assert.equal(sceneRes.issue, undefined);
  assert.equal(sceneRes.reference.assetId, '5748161');
});

test('model resolver handles live snapshot Happy Wan & Lingmeng parameters and binding detection', async () => {
  const snapshot = await fixture('models-live-snapshot.json');
  const models = normalizeVideoModelsCatalog(snapshot, 6);
  assert.equal(models.length, 2);

  const happy = models.find((m) => m.modelCode === 'happywan-mv')!;
  assert.equal(happy.name, 'Happy Wan');
  assert.equal(happy.duration.max, 45);
  assert.equal(happy.referenceImages.maxFiles, 50);

  const params = buildValidatedModelParams(
    happy,
    { aspectRatio: '9:16', resolution: '480p', sound: 'on', amount: 1 },
    30
  );
  assert.equal(params.duration, 30);
  assert.equal(params.resolution, '480p');
  assert.equal(params.aspect_ratio, '9:16');
  assert.equal(params.sound, 'on');
  assert.equal(params.amount, 1);

  assert.equal(requiresLingmengBinding('happywan-mv'), false);
  assert.equal(requiresLingmengBinding('lingmeng-mv-2.5'), true);
  assert.equal(lingmengBindType('lingmeng-mv-2.5'), 1);
  assert.equal(lingmengBindType('lingmeng-mv-2.5-overseas'), 2);
});

test('prompt compiler emits Lingmeng @图片N syntax and Happy Wan 图一 syntax', () => {
  const refs: any[] = [
    {
      slotKey: '人物·林岚',
      kind: 'character',
      name: '林岚',
      label: '林岚',
      source: 'cloud',
      refKey: 'a',
      confidence: 'exact',
      choices: [],
      locked: false,
      state: '黑衣'
    },
    {
      slotKey: '场景·车站',
      kind: 'scene',
      name: '车站',
      label: '车站',
      source: 'cloud',
      refKey: 'b',
      confidence: 'exact',
      choices: [],
      locked: false
    }
  ];

  const happyOut = compileShotPrompt({
    mode: 'workbench',
    template: { id: 't', name: 't', version: 1, aspectRatio: '9:16', description: '', body: '电影感分镜。' },
    modelCode: 'happywan-mv',
    heading: '1-1 车站 内 夜',
    duration: 30,
    references: refs,
    positions: { 林岚: { x: -1, y: 0, z: 0, angle: 90, pose: '站' } },
    voiceOnly: [],
    source: '林岚：你好。',
    beats: [],
    hasPreviousInScene: false
  });
  assert.ok(happyOut.prefix.includes('图一为林岚'));
  assert.ok(happyOut.prefix.includes('图二为车站'));

  const lingmengOut = compileShotPrompt({
    mode: 'workbench',
    template: { id: 't', name: 't', version: 1, aspectRatio: '9:16', description: '', body: '电影感分镜。' },
    modelCode: 'lingmeng-mv-2.5',
    heading: '1-1 车站 内 夜',
    duration: 30,
    references: refs,
    positions: {},
    voiceOnly: [],
    source: '林岚：你好。',
    beats: [],
    hasPreviousInScene: false
  });
  assert.ok(lingmengOut.prefix.includes('@图片1为林岚'));
  assert.ok(lingmengOut.prefix.includes('@图片2为车站'));
});
