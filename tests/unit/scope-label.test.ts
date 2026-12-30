import assert from 'node:assert/strict';
import test from 'node:test';
import { matchAssetSlot, normalizePlaceKey, parseAssetLabel, type MatchContext } from '../../src/core/asset-matcher.ts';
import { flashVariants, isFlashAsset, isSamePictureCopy, scopedItemNames } from '../../src/core/scope-label.ts';
import { suggestions } from '../../src/client/director-model.ts';
import type { AssetKind, CatalogAsset, ResolvedReference, ShotPlan } from '../../src/shared/types.ts';

function image(
  label: string,
  kind: AssetKind = 'character',
  id = label,
  source: CatalogAsset['source'] = 'local'
): CatalogAsset {
  return {
    id,
    kind,
    source,
    label,
    ...parseAssetLabel(label, kind),
    refKey: id,
    digest: `digest:${id}`,
    ...(source === 'local' ? { localPath: `${id}.png` } : { url: `https://example.invalid/${id}.png` })
  };
}
function context(sceneId: string, patch: Partial<MatchContext> = {}): MatchContext {
  return {
    sceneId,
    shotId: `${sceneId}.2`,
    timeOfDay: '日',
    movementText: '',
    allActorsInShot: [],
    manualBindings: {},
    characterMemory: new Map(),
    colors: {},
    ...patch
  };
}
const actor = (name: string, catalog: CatalogAsset[], sceneId: string, patch?: Partial<MatchContext>) =>
  matchAssetSlot('character', name, catalog, context(sceneId, patch));

test('范围：按集和场做闭区间数值比较，支持混排、全角数字和段号，不把区间端点当成场号提示', () => {
  const portrait = image('１！５陆川');
  assert.deepEqual(
    ['1-1', '2-12', '5-100', '6-1'].map((id) => actor('陆川', [portrait], id).reference.refKey),
    [portrait.id, portrait.id, portrait.id, '']
  );
  const look = image('1-2！5-3陆大丫 · 露棉絮破袄');
  assert.deepEqual([look.baseName, look.state, look.sceneTags], ['陆大丫', '露棉絮破袄', []]);
  for (const id of ['1-2', '1-12', '4-21', '5-3'])
    assert.equal(actor('陆大丫', [look], id).reference.state, '露棉絮破袄');
  for (const id of ['1-1', '5-4', '15-3']) assert.equal(actor('陆大丫', [look], id).issue?.code, 'MISSING_ASSET');
  assert.equal(actor('陆大', [look], '1-2').issue?.code, 'MISSING_ASSET');
  for (const [label, id, name, outfit] of [
    ['2-2村民甲 · 粗布短打', '2-2', '村民甲', '粗布短打'],
    ['5-2王婆子 · 破旧棉袄', '5-2', '王婆子', '破旧棉袄']
  ] as const) {
    assert.equal(actor(name, [image(label)], id).reference.state, outfit);
    assert.equal(actor(name, [image(label)], id + '1').reference.confidence, 'missing');
  }
  assert.equal(parseAssetLabel('09号队员').baseName, '09号队员');
  assert.equal(parseAssetLabel('1-1.2参考', 'reference').baseName, '1-1.2参考');
});

test('场景：并列场次、连续范围、空间层级和时段均须匹配，兼容旧快照中的脏 baseName', () => {
  const day = image('1-2!2-1，4-2，5-3陆家破屋·外屋 日内', 'scene');
  const noon = image('2-3！3-1陆家破屋·外屋 · 午后 内', 'scene');
  const night = image('4-1陆家破屋·里屋 · 夜 内', 'scene');
  const woods = image('2-2，5-1 后山雪林 日外', 'scene');
  assert.equal(day.baseName, '陆家破屋·外屋');
  assert.equal(normalizePlaceKey('陆家破屋·外屋 · 午后 内'), '陆家破屋外屋');
  const catalog = [day, { ...noon, baseName: noon.label, state: '' }, night, woods];
  const scene = (id: string, name = '陆家破屋外屋', timeOfDay = '日') =>
    matchAssetSlot('scene', name, catalog, context(id, { timeOfDay })).reference;
  for (const id of ['1-2', '1-22', '2-1', '4-2', '5-3']) assert.equal(scene(id).refKey, day.id);
  for (const id of ['1-1', '2-2', '3-2', '4-1', '5-4']) assert.equal(scene(id).confidence, 'missing');
  for (const id of ['2-3', '2-23', '3-1']) assert.equal(scene(id).state, '午后');
  assert.equal(scene('3-1', '陆家破屋·外屋', '夜').confidence, 'missing');
  assert.equal(scene('4-1', '陆家破屋里屋', '夜').refKey, night.id);
  assert.equal(scene('4-1', '陆家破屋里屋', '日').confidence, 'missing');
  assert.equal(scene('4-1', '陆家破屋外屋', '夜').confidence, 'missing');
  for (const id of ['2-2', '5-1']) assert.equal(scene(id, '后山雪林').refKey, woods.id);
  const competing = [image('2-3陆家破屋·外屋 日内', 'scene'), image('2-3陆家破屋·外屋 午后 内', 'scene')];
  for (const timeOfDay of ['午后', '日'])
    assert.equal(
      matchAssetSlot('scene', '陆家破屋外屋', competing, context('2-3', { timeOfDay })).reference.state,
      timeOfDay
    );
});

test('优先级：闪回 > 单场 > 区间 > 普通，闪回按编号限定且不能套用正片人工绑定', () => {
  const plain = image('陆川', 'character', 'generic', 'cloud');
  const range = image('1-1！5-3陆川');
  const exact = image('1-1、2-2陆川 · 灰衣');
  const flash = image('1-1（闪回1）陆川');
  const second = image('1-1（闪切2）陆川');
  const catalog = [plain, range, exact, second, flash];
  const movementText = '△【闪切 １】陆川走进屋。';
  assert.equal(actor('陆川', catalog, '1-1', { movementText }).reference.refKey, flash.id);
  assert.equal(actor('陆川', catalog, '1-1', { movementText: '△闪回12' }).reference.refKey, exact.id);
  assert.equal(actor('陆川', catalog, '1-1', { movementText, flashIndex: null }).reference.refKey, exact.id);
  assert.equal(actor('陆川', catalog, '3-2').reference.refKey, range.id);
  assert.equal(actor('陆川', catalog, '6-1').reference.refKey, plain.id);
  const manualBindings = { '人物·陆川': plain.refKey };
  const fb = actor('陆川', catalog, '1-1', { flashIndex: 2, movementText, manualBindings }).reference;
  assert.deepEqual([fb.name, fb.slotKey, fb.refKey], ['陆川', '人物·陆川（闪回2）', second.id]);
  assert.equal(
    actor('陆川', catalog, '1-1', { flashIndex: 3, movementText, manualBindings }).issue?.code,
    'MISSING_ASSET'
  );
  assert.equal(actor('陆川', catalog, '1-1', { flashIndex: null, manualBindings }).reference.refKey, plain.id);
  assert.equal(
    actor('陆川', catalog, '1-1', { flashIndex: 2, manualBindings: { [fb.slotKey]: flash.id } }).reference.confidence,
    'manual'
  );
  assert.equal(
    actor('陆川', catalog, '1-1', { manualBindings: { '人物·陆川': 'removed' } }).issue?.code,
    'MISSING_ASSET'
  );
});

test('闪回版本按场次和裸人名独立去重排序，保留妆造，不返回其他人和其他场次', () => {
  const liu = image('1-1（闪回2）柳氏 · 红棉袄');
  const zhao = image('1-1（闪回2）赵员外 · 貂裘大氅');
  const catalog = [
    image('1-1(闪切10)柳氏'),
    liu,
    zhao,
    image('1-1（闪回2）柳氏 · 绿棉袄'),
    image('2-1（闪回1）柳氏'),
    image('1-1柳氏')
  ];
  assert.equal(isFlashAsset(liu), true);
  assert.equal(isFlashAsset(catalog.at(-1)!), false);
  assert.deepEqual(flashVariants(catalog, '1-1', '柳氏'), [2, 10]);
  assert.deepEqual(flashVariants(catalog, '1-1', '赵员外'), [2]);
  assert.deepEqual(flashVariants(catalog, '1-1', '柳'), []);
  assert.deepEqual(flashVariants(catalog, '2-1', '柳氏'), [1]);
  assert.equal(actor('柳氏', catalog, '1-1', { flashIndex: 2 }).issue?.code, 'AMBIGUOUS_ASSET');
  assert.equal(
    actor('柳氏', catalog, '1-1', { flashIndex: 2, movementText: '△柳氏穿上红棉袄。' }).reference.refKey,
    liu.id
  );
  assert.equal(actor('赵员外', catalog, '1-1', { movementText: '△【闪回2】赵员外。' }).reference.state, '貂裘大氅');
});

test('同范围同名优先本地；云端和本地同一妆造副本优先云端，不同妆造同级仍报歧义', () => {
  const label = '1-2！5-3陆大丫 · 露棉絮破袄';
  const cloud = image(label, 'character', 'c', 'cloud'),
    local = image(label, 'character', 'l');
  const catalog = [cloud, local];
  const chosen = actor('陆大丫', catalog, '1-2').reference;
  assert.deepEqual([chosen.refKey, chosen.digest, chosen.choices], ['l', local.digest, ['l', 'c']]);
  const manual = actor('陆大丫', catalog, '1-2', { manualBindings: { '人物·陆大丫': 'c' } }).reference;
  assert.deepEqual([manual.refKey, manual.digest, manual.confidence], ['c', cloud.digest, 'manual']);
  const blue = image('1-2！5-3陆大丫 · 蓝棉袄', 'character', 'blue', 'cloud');
  const blueTie = actor('陆大丫', [...catalog, blue], '1-2');
  assert.equal(blueTie.issue?.code, 'AMBIGUOUS_ASSET');
  assert.equal(blueTie.reference.choices.length, 3);
  const localDuplicate = image(label, 'character', 'other');
  const localTie = actor('陆大丫', [...catalog, localDuplicate], '1-2');
  assert.equal(localTie.issue?.code, 'AMBIGUOUS_ASSET');
  assert.equal(localTie.reference.choices.length, 3);
  const cloudCopy = image('1-1！5-3陆大丫 · 露棉絮破袄', 'character', 'another', 'cloud');
  const merged = actor('陆大丫', [...catalog, cloudCopy], '1-2');
  assert.equal(merged.issue?.code, undefined);
  assert.equal(merged.reference.refKey, cloudCopy.id);
  assert.equal(
    actor('陆大丫', [...catalog, blue], '1-2', { movementText: '△陆大丫穿上蓝棉袄。' }).reference.refKey,
    blue.id
  );
  assert.equal(
    actor('陆大丫', [...catalog, blue], '1-2', { movementText: '△陆大丫脱下蓝棉袄。' }).issue?.code,
    'AMBIGUOUS_ASSET'
  );
});

test('空格分隔的多场范围完整解析；云端无妆造与本地有妆造的同一人物合并为云端', () => {
  const local = image('1-1！6-1 7-1 陆川 · 补丁旧棉袄', 'character', 'local');
  assert.deepEqual([local.baseName, local.state], ['陆川', '补丁旧棉袄']);
  const cloud = image('1-1！5-3陆川', 'character', 'cloud', 'cloud');
  const merged = actor('陆川', [cloud, local], '6-1');
  assert.equal(merged.issue?.code, undefined);
  assert.equal(merged.reference.refKey, local.id);
  const overlap = actor('陆川', [cloud, local], '1-1');
  assert.equal(overlap.issue?.code, undefined);
  assert.equal(overlap.reference.refKey, cloud.id);
  assert.equal(actor('陆川', [local], '7-1').issue?.code, undefined);
  assert.equal(actor('陆川', [local], '8-1').issue?.code, 'MISSING_ASSET');
});

test('来源副本判断：同图可合并，不同妆造与场次外不外推', () => {
  const cloud = image('1-1！5-3陆川', 'character', 'cloud', 'cloud');
  const local = image('1-1！6-1 7-1 陆川 · 补丁旧棉袄', 'character', 'local');
  assert.equal(isSamePictureCopy(cloud, local, '1-1'), true);
  assert.equal(isSamePictureCopy(cloud, local, '7-1'), false);
  const otherLook = image('1-1 陆川 · 深蓝棉袄', 'character', 'other');
  assert.equal(isSamePictureCopy(local, otherLook, '1-1'), false);
  const sceneCloud = image('陆家破屋·外屋 · 破败雪日', 'scene');
  const sceneLocal = image('1-2！2-1 4-2 陆家破屋·外屋 · 破败雪日', 'scene');
  assert.equal(isSamePictureCopy(sceneCloud, sceneLocal, '4-2'), true);
});

test('※ 全剧标记：不写场次前缀也保留主名，并按普通候选覆盖任意场次', () => {
  const wildcard = image('※ 甲 · 白衣', 'character', 'wild');
  assert.deepEqual([wildcard.baseName, wildcard.state], ['甲', '白衣']);
  assert.equal(actor('甲', [wildcard], '99-9').issue?.code, undefined);
  const scene = image('※ 客厅 · 破败雪日', 'scene', 'scene-wild');
  assert.deepEqual([scene.baseName, scene.state], ['客厅', '破败雪日']);
});

test('限定图不进入通用人物记忆，范围外不能经旧记忆、手动历史或模糊匹配复活', () => {
  const scoped = image('2-2村民甲 · 粗布短打');
  const characterMemory = new Map<string, CatalogAsset>();
  const catalog = [scoped, image('村民甲·灰袍'), image('村民甲·黑衣')];
  assert.equal(actor('村民甲', catalog, '2-2', { characterMemory }).reference.refKey, scoped.id);
  assert.equal(characterMemory.size, 0);
  characterMemory.set('人物·村民甲', scoped);
  const outside = actor('村民甲', catalog, '2-3', { characterMemory });
  assert.equal(outside.issue?.code, 'AMBIGUOUS_ASSET');
  assert.ok(!outside.reference.choices.includes(scoped.id));
  assert.equal(actor('村民甲', [scoped], '2-3', { characterMemory }).issue?.code, 'MISSING_ASSET');
  assert.equal(
    actor('村民甲', catalog, '2-3', { characterMemory, manualBindings: { '人物·村民甲': scoped.refKey } }).reference
      .confidence,
    'manual'
  );
  assert.equal(characterMemory.size, 0);
  actor('村民甲', catalog, '2-3', { characterMemory, movementText: '△村民甲穿上黑衣。' });
  assert.equal(actor('村民甲', catalog, '2-3', { characterMemory }).reference.confidence, 'memory');
});

test('物品仅从本场动作原文识别有范围和旧名，旧快照亦可匹配，过期物品不建槽', () => {
  const item = image('1-2！2-2玉佩 · 破损', 'item');
  const catalog = [
    { ...item, baseName: item.label },
    image('2-2玉佩', 'item'),
    image('5-3金簪', 'item'),
    image('银针', 'item'),
    image('2-2（闪回1）铜镜', 'item')
  ];
  const text = '△陆川将玉佩、金簪、银针和铜镜收起。';
  assert.deepEqual(scopedItemNames(catalog, '1-1', text), ['银针']);
  assert.deepEqual(scopedItemNames(catalog, '2-2', text), ['玉佩', '银针']);
  assert.deepEqual(scopedItemNames(catalog, '2-2', '【闪回1】' + text), ['玉佩', '银针', '铜镜']);
  assert.deepEqual(scopedItemNames(catalog, '2-2', '△陆川起身。'), []);
  assert.equal(matchAssetSlot('item', '玉佩', catalog, context('2-1')).reference.refKey, item.id);
});

test('前后端建议顺序一致，已配图和锁定槽不建议；同段正片和编号闪回建议互不串图', () => {
  const range = image('1-1！5-3陆川'),
    ordinary = image('陆川'),
    flash = image('1-1（闪回1）陆川');
  const exact = image('1-1陆川'),
    cloud = image('1-1陆川', 'character', 'cloud', 'cloud');
  const catalog = [ordinary, cloud, range, flash, exact, image('1-2陆川')];
  const normal = actor('陆川', catalog, '1-1', { flashIndex: null }).reference;
  const empty: ResolvedReference = { ...normal, refKey: '', localPath: undefined, confidence: 'missing' };
  const fb = { ...empty, slotKey: '人物·陆川（闪回1）' };
  const shot = {
    id: '1-1.2',
    scene: '1-1',
    source: '△陆川推门。△【闪回1】陆川走来。',
    references: [empty, fb]
  } as ShotPlan;
  const before = JSON.stringify([catalog, shot]);
  assert.deepEqual(suggestions(shot, empty, catalog), [exact, cloud, range, ordinary]);
  assert.deepEqual(suggestions(shot, fb, catalog), [flash]);
  assert.deepEqual(suggestions(shot, normal, catalog), []);
  assert.deepEqual(suggestions(shot, { ...empty, locked: true }, catalog), []);
  assert.equal(JSON.stringify([catalog, shot]), before);
});
