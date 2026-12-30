import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clock,
  isBound,
  omittedSlots,
  pickerOptions,
  scriptLines,
  suggestions
} from '../../src/client/director-model.ts';
import type { ShotPlan, CatalogAsset, ResolvedReference } from '../../src/shared/types.ts';
const shot = (id: string, source = '') =>
  ({ id, place: '小院外屋', source, references: [], issues: [] }) as unknown as ShotPlan;
const character = {
  kind: 'character',
  name: '小冬',
  refKey: '',
  slotKey: '人物·小冬',
  choices: [],
  confidence: 'missing',
  locked: false
} as unknown as ResolvedReference;
const scene = { ...character, kind: 'scene', name: '小院外屋' } as ResolvedReference;
const picture = (label: string, kind = 'character') =>
  ({ kind, refKey: label, label, localPath: label + '.png', source: 'local' }) as CatalogAsset;
const count = (id: string, label: string) => suggestions(shot(id), character, [picture(label)]).length;
test('连续范围、单场及逗号并列均按集场数值匹配，不误用同名图片', () => {
  assert.equal(count('5-12.1', '1！5小冬 · 冬袄'), 1);
  assert.equal(count('6-1', '1！5小冬'), 0);
  assert.equal(count('2-12.2', '2-1小冬'), 0);
  assert.equal(count('3-1.2', '1-1，3-1小冬'), 1);
  assert.equal(count('2-1.3', '1-1，3-1小冬'), 0);
  assert.equal(count('2-1.1', '1-2!2-1小冬'), 1);
  assert.equal(count('5-1', '1-1！5-3小冬梅'), 0);
  assert.equal(count('2-1', '2-1（闪回2）小冬'), 0);
  assert.equal(
    suggestions(shot('2-1.2', '△ 【闪切2】小冬走入屋内。'), character, [picture('2-1（闪回2）小冬')]).length,
    1
  );
});
test('场景分时与集场列表：候选只读，准确选场优先；真实引用不可被改为建议', () => {
  const day = picture('1-2!2-1，4-2，5-3小院·外屋 日内', 'scene');
  const noon = picture('2-3！3-1小院·外屋 · 午后 内', 'scene');
  const list = Object.freeze([day, noon]) as unknown as CatalogAsset[];
  assert.deepEqual(suggestions(shot('2-3.2'), scene, list), [noon]);
  assert.deepEqual(suggestions(shot('5-3'), scene, list), [day]);
  assert.deepEqual(suggestions(shot('4-1'), scene, list), []);
  const real = { ...scene, refKey: 'abc', localPath: 'day.png', confidence: 'manual' } as ResolvedReference;
  assert.equal(isBound(real), true);
  assert.deepEqual(suggestions(shot('2-3'), real, list), []);
  assert.equal(isBound({ ...real, confidence: 'ambiguous' }), false);
  assert.equal(suggestions(shot('2-3'), { ...scene, locked: true }, list).length, 0);
});
test('漏掉的未配图人物只统计一次，不改变引用、顺序或时长', () => {
  const row = shot('2-3');
  row.references = [character];
  row.issues = ['人物·小冬', '场景·屋', '场景·屋'].map((slotKey) => ({
    slotKey,
    code: 'MISSING_ASSET',
    severity: 'warning',
    message: '跳过'
  }));
  const pristine = JSON.stringify(row);
  assert.deepEqual(omittedSlots(row), ['场景·屋']);
  assert.equal(JSON.stringify(row), pristine);
  assert.equal(clock(145), '02:25');
});
test('审看对白保留原行，包括 VO、OS、标点和动作冒号', () => {
  const s = ['△ 画面：风雪。', '小冬（VO）：别动！', '石头OS：等一等……'];
  const lines = scriptLines(s.join('\n'));
  assert.deepEqual(
    lines.map((x) => x.speaker + x.text),
    s
  );
  assert.equal(lines[0]!.speaker, '');
});

test('换图候选合并云端/本地同一张图：保持当前绑定、默认云端，不同妆造仍可选', () => {
  const item = (source: 'cloud' | 'local', refKey: string, label: string, state = '') =>
    ({ kind: 'character', source, refKey, label, baseName: '小冬', state }) as CatalogAsset;
  const cloud = item('cloud', 'c', '1-1！5-3小冬');
  const local = item('local', 'l', '1-1！6-1 7-1 小冬 · 冬袄', '冬袄');
  const other = item('local', 'o', '7-1 小冬 · 春衫', '春衫');
  const options = [cloud, local, other];
  assert.deepEqual(
    pickerOptions(options, '', '1-1').map((a) => a.refKey),
    ['c', 'o']
  );
  assert.deepEqual(
    pickerOptions(options, 'l', '1-1').map((a) => a.refKey),
    ['l', 'o']
  );
  assert.deepEqual(
    pickerOptions(options, '', '7-1').map((a) => a.refKey),
    ['c', 'l', 'o']
  );
});
