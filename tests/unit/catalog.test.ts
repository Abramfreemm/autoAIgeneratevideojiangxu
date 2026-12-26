import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { link, mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { matchAssetSlot, parseAssetLabel, scanLocalAssets, type MatchContext } from '../../src/core/asset-matcher.ts';
import { buildCatalog, catalogPage, extraAction, filterCatalog } from '../../src/core/catalog.ts';
import type { CatalogAsset, ResolvedReference, ShotIssue } from '../../src/shared/types.ts';

test('外文道具名不被截断成人物姓氏，云端复合场景保留空间与时段', () => {
  assert.equal(parseAssetLabel('Vera Kestrel 测试舱登录控制台', 'item').baseName, 'Vera Kestrel 测试舱登录控制台');
  assert.deepEqual(parseAssetLabel('周里正家·堂屋 · 日间', 'scene'), {
    baseName: '周里正家·堂屋',
    state: '日',
    sceneTags: []
  });
});

// Synthetic signatures only: the scanner recognizes media, it must not decode pixels.
const png = Buffer.from('89504e470d0a1a0a0000000d', 'hex');
const jpeg = Buffer.from('ffd8ffe000104a4649460001', 'hex');
const webp = Buffer.from('524946460000000057454250', 'hex');
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

async function workspace(t: TestContext) {
  const sandbox = await mkdtemp(join(tmpdir(), 'jiangxu-catalog-'));
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  const root = join(sandbox, 'project');
  const put = async (name: string, bytes = png) => {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
    return path;
  };
  return { root, sandbox, put };
}

function context(overrides: Partial<MatchContext> = {}): MatchContext {
  return {
    sceneId: '1-2',
    shotId: '1-2.1',
    timeOfDay: '日',
    movementText: '',
    allActorsInShot: [],
    manualBindings: {},
    characterMemory: new Map(),
    colors: {},
    ...overrides
  };
}

test('all root categories coexist with legacy assets; only category roots and explicitly selected subtrees are read', async (t) => {
  const { root, put } = await workspace(t);
  const files = [
    ['资产/角色/甲·蓝衣.png', 'character'],
    ['资产/场地/车站-夜.jpeg', 'scene'],
    ['资产/生物/飞鸟.png', 'item'],
    ['资产/其他/背光.png', 'reference'],
    ['资产/静物.png', 'reference'],
    ['人物图/丁.png', 'character'],
    ['角色图/乙.png', 'character'],
    ['场景图/大厅·晨.png', 'scene'],
    ['物品图/笔.WEBP', 'item'],
    ['道具图/墨.JPG', 'item'],
    ['参考图/1-2.png', 'reference'],
    ['CHARACTERS/Test.png', 'character'],
    ['Props/box.png', 'item']
  ] as const;
  for (const [path] of files) await put(path, /\.jpe?g$/i.test(path) ? jpeg : /\.webp$/i.test(path) ? webp : png);
  for (const path of [
    '工程.png',
    '匠序/角色图/丁.png',
    '输出/场景图/大厅.png',
    '其它/资产/图.png',
    '素材/子目录/角色/戊.png',
    '资产/匠序/内部.png',
    '场景图/输出/内部.png',
    '参考图/成片与尾帧/内部.png',
    '人物图/剧本.txt.script/内部.png',
    '资产/node_modules/内部.png',
    '资产/.cache/内部.png',
    '资产/.点.png',
    '资产/内部.docx'
  ])
    await put(path);
  const list = await scanLocalAssets(root);
  assert.equal(list.length, files.length);
  assert.deepEqual(new Map(list.map((a) => [a.refKey, a.kind])), new Map(files));
  assert.ok(
    list.every((a) => a.refKey === a.localPath && a.source === 'local' && a.id === `local:${a.digest.slice(0, 16)}`)
  );
  assert.deepEqual(
    (await scanLocalAssets(root, '素材/子目录')).map((a) => a.refKey),
    ['素材/子目录/角色/戊.png']
  );
  for (const bad of ['', '.', '..', '../', '资产/../输出', '匠序', '输出', '/资产', 'C:\\资产']) {
    assert.deepEqual(await scanLocalAssets(root, bad), []);
  }
});

test('actor and look folders preserve display labels, tags and paths; numbered props and compound day/night scene names match', async (t) => {
  const { root, put } = await workspace(t);
  await put('角色图/苏明远/蓝衫.png');
  await put('角色图/苏明远/造型/红衣/正面.png', Buffer.concat([png, Buffer.from([1])]));
  await put('角色图/陆川/陆川·工装 1-2.png');
  await put('角色图/小甲/主图.png');
  await put('资产/人物/大乙·灰袍.png');
  await put('场景图/周里正家·堂屋 · 日间.png');
  await put('场景图/周里正家·堂屋 · 夜间.png', Buffer.concat([png, Buffer.from([2])]));
  await put('物品图/道具13-皇帝御赐圣旨.png');
  const list = await scanLocalAssets(root);
  const get = (stem: string) => list.find((a) => a.label === stem)!;
  assert.equal(get('蓝衫').baseName, '苏明远');
  assert.equal(get('蓝衫').state, '蓝衫');
  assert.equal(get('正面').state, '红衣');
  assert.equal(get('主图').baseName, '小甲');
  assert.equal(get('主图').state, '');
  assert.equal(get('大乙·灰袍').state, '灰袍');
  assert.equal(get('陆川·工装 1-2').state, '工装');
  assert.deepEqual(get('陆川·工装 1-2').sceneTags, ['1-2']);
  assert.equal(get('道具13-皇帝御赐圣旨').baseName, '皇帝御赐圣旨');
  assert.equal(get('周里正家·堂屋 · 日间').baseName, '周里正家·堂屋');
  assert.equal(matchAssetSlot('scene', '周里正家·堂屋', list, context()).reference.state, '日');
  assert.equal(matchAssetSlot('scene', '周里正家·堂屋', list, context({ timeOfDay: '夜' })).reference.state, '夜');
  const selected = matchAssetSlot('character', '苏明远', list, context({ movementText: '苏明远换上红衣。' }));
  assert.equal(selected.reference.refKey, '角色图/苏明远/造型/红衣/正面.png');
});

test('magic, extension and 25 MiB cap are checked; multi-chunk digest covers the exact bytes', async (t) => {
  const { root, put } = await workspace(t);
  await put('资产/空.png', Buffer.alloc(0));
  await put('资产/短.png', png.subarray(0, 8));
  await put('资产/假.png', Buffer.from('<html>ignore</html>'));
  await put('角色图/错.jpg', png);
  await put('参考图/视频.webp', Buffer.from('0000ftypisom'));
  await put('物品图/音频.png', Buffer.from('RIFF0000WAVE'));
  await truncate(await put('资产/超限.png'), 25 * 1024 * 1024 + 1);
  const payload = Buffer.concat([png, Buffer.alloc(2 * 64 * 1024 + 3, 127)]);
  await put('资产/完整.PNG', payload);
  const list = await scanLocalAssets(root);
  assert.deepEqual(
    list.map((a) => [a.refKey, a.digest]),
    [['资产/完整.PNG', digest(payload)]]
  );
});

test('hard links, category junctions, nested redirects and directory cycles are excluded', async (t) => {
  const { root, sandbox, put } = await workspace(t);
  const outside = join(sandbox, 'other');
  await mkdir(outside);
  await writeFile(join(outside, '外部.png'), png);
  await put('资产/人物/本人.png');
  await link(join(outside, '外部.png'), join(root, '资产', '硬链接.png'));
  const type = process.platform === 'win32' ? 'junction' : 'dir';
  await symlink(outside, join(root, '角色图'), type);
  await symlink(outside, join(root, '资产', '嵌套'), type);
  await symlink(root, join(root, '资产', '循环'), type);
  await symlink(join(root, '资产'), join(root, '人物图'), type);
  if (process.platform !== 'win32') await symlink(join(outside, '外部.png'), join(root, '资产', '别名.png'));
  assert.deepEqual(
    (await scanLocalAssets(root)).map((a) => a.refKey),
    ['资产/人物/本人.png']
  );
  assert.deepEqual(await scanLocalAssets(root, '角色图'), []);
});

test('identical image aliases count once at each evidence level; every manual path and distinct image stays available', async (t) => {
  const { root, put } = await workspace(t);
  await put('资产/人物/甲.png');
  await put('人物图/甲.png');
  await put('角色图/甲/白衣.png');
  await put('角色图/甲/灰袍 1-2.png');
  await put('角色图/甲/工装 1-2.png');
  const copies = await scanLocalAssets(root);
  const auto = matchAssetSlot('character', '甲', copies, context());
  assert.equal(auto.issue, undefined);
  assert.ok(auto.reference.refKey.includes('1-2'));
  assert.equal(auto.reference.choices.length, copies.length);
  for (const { refKey } of copies) {
    const manual = matchAssetSlot('character', '甲', copies, context({ manualBindings: { '人物·甲': refKey } }));
    assert.equal(manual.reference.refKey, refKey);
    assert.equal(manual.reference.confidence, 'manual');
  }
  const noTag = context({ sceneId: '2-4', shotId: '2-4' });
  assert.equal(matchAssetSlot('character', '甲', copies, noTag).reference.refKey, '资产/人物/甲.png');
  const different = { ...copies[0]!, refKey: 'different', digest: 'different', state: '黑衣' };
  assert.equal(
    matchAssetSlot('character', '甲', [...copies, different], context({ ...noTag, characterMemory: new Map() })).issue,
    undefined
  );
  const white = copies.find((a) => a.state === '白衣')!;
  const pool = [different, white, { ...white, refKey: 'copy' }];
  assert.equal(
    matchAssetSlot('character', '甲', pool, context({ movementText: '甲换上白衣。' })).reference.refKey,
    white.refKey
  );
  const ambiguous = matchAssetSlot('character', '甲', pool, context());
  assert.equal(ambiguous.issue?.code, 'AMBIGUOUS_ASSET');
  assert.match(ambiguous.issue!.message, /2 张/);
  assert.equal(ambiguous.reference.choices.length, 3);
  assert.equal(
    matchAssetSlot('character', '甲', [white, { ...white, kind: 'reference', refKey: 'ref' }], context()).issue?.code,
    'AMBIGUOUS_ASSET'
  );
});

const image: CatalogAsset = {
  id: 'a',
  source: 'local',
  kind: 'character',
  label: 'Ａlex',
  baseName: 'Alex',
  state: '白衣',
  sceneTags: ['3-5'],
  digest: 'local-digest',
  refKey: '人物图/Alex/白衣.png',
  localPath: '人物图/Alex/白衣.png'
};
const other: CatalogAsset = {
  ...image,
  id: 'b',
  label: 'Box',
  baseName: 'Box',
  state: '',
  sceneTags: [],
  kind: 'item',
  source: 'cloud',
  url: 'https://example.invalid/b.png',
  localPath: undefined,
  refKey: '项目/物品/Box #b',
  digest: 'b'
};
const ref = (patch: Partial<ResolvedReference> = {}): ResolvedReference => ({
  ...image,
  name: 'Alex',
  slotKey: '人物·Alex',
  confidence: 'manual',
  choices: [other.refKey],
  locked: false,
  ...patch
});
const issue = (code: ShotIssue['code'], slotKey?: string): ShotIssue => ({
  code,
  severity: 'warning',
  message: 'test',
  slotKey
});

test('usage indexes by refKey, never by choices, digest or generated images; filters compose and paging clamps', () => {
  const alias = { ...image, refKey: '人物图/副本.png', localPath: '人物图/副本.png' };
  const index = buildCatalog({
    assetsCatalog: [image, other, alias, image],
    shots: [
      { references: [ref({ kind: 'tail_frame' }), ref({ kind: 'blocking_plate' })], issues: [] },
      { references: [ref(), ref({ extra: true })], issues: [] },
      { references: [ref()], issues: [] }
    ]
  });
  assert.equal(index.entries.length, 3);
  assert.equal(index.used, 1);
  assert.deepEqual(index.entries[0]!.shotIndices, [1, 2]);
  assert.deepEqual(
    filterCatalog(index.entries, { usage: 'unused' }).map((x) => x.asset),
    [other, alias]
  );
  assert.deepEqual(
    filterCatalog(index.entries, { query: 'aLeX 白衣 3-5', kind: 'character', source: 'local', usage: 'used' }).map(
      (x) => x.asset
    ),
    [image]
  );
  assert.equal(filterCatalog(index.entries, { query: '人物图\\Alex' }).length, 1);
  assert.equal(filterCatalog(index.entries, { source: 'cloud', kind: 'character' }).length, 0);
  assert.equal(filterCatalog(index.entries, { usage: 'current' }, 0).length, 0);
  assert.equal(filterCatalog(index.entries, { usage: 'current' }, 2).length, 1);
  assert.deepEqual(catalogPage([1, 2, 3], 9, 2), { page: 1, pages: 2, rows: [3] });
  assert.deepEqual(catalogPage([], 2), { page: 0, pages: 1, rows: [] });
  assert.equal(catalogPage(Array.from({ length: 100 }), 0).rows.length, 8);
});

test('strict, skipped, ambiguous and stale extra issues retain original shot indices without double counting', () => {
  const missing = ref({ confidence: 'missing', refKey: '' });
  const index = buildCatalog({
    assetsCatalog: [image],
    shots: [
      { references: [missing], issues: [{ ...issue('MISSING_ASSET', missing.slotKey), severity: 'error' }] },
      { references: [], issues: [issue('AMBIGUOUS_ASSET', '人物·乙'), issue('MISSING_ASSET', '场景·街道')] },
      { references: [ref({ confidence: 'ambiguous' })], issues: [issue('DUPLICATE_ASSET')] },
      {
        references: [ref({ extra: true, refKey: 'stale', confidence: 'missing' })],
        issues: [issue('EXTRA_ASSET_INVALID')]
      },
      {
        references: [ref({ kind: 'blocking_plate', confidence: 'missing' })],
        issues: [issue('EXTRA_ASSET_INVALID'), issue('WAITING_TAIL_FRAME')]
      }
    ]
  });
  assert.equal(index.used, 0);
  assert.deepEqual(
    index.missing.map((p) => [p.shotIndex, p.warning, p.extraKey]),
    [
      [0, false, undefined],
      [1, true, undefined],
      [3, false, 'stale']
    ]
  );
  assert.deepEqual(
    index.conflicts.map((p) => p.shotIndex),
    [1, 2, 2]
  );
});

test('extra actions prevent duplicate image attachments while allowing only exact extra removal', () => {
  assert.equal(extraAction(image), 'no-shot');
  assert.equal(extraAction(image, { references: [] }), 'add');
  assert.equal(extraAction(image, { references: [ref()] }), 'in-use');
  assert.equal(extraAction(image, { references: [ref(), ref({ extra: true })] }), 'remove');
  assert.equal(extraAction(image, { references: [ref({ extra: true, refKey: 'copy' })] }), 'in-use');
  assert.equal(extraAction(other, { references: [ref({ url: other.url })] }), 'in-use');
});
