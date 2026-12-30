import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { applyAssetNamingPlan, buildAssetNamingPlan } from '../../src/core/asset-naming.ts';

const png = Buffer.from('89504e470d0a1a0a0000000d', 'hex');

async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'jiangxu-naming-'));
  const put = async (name: string) => {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, png);
  };
  await writeFile(
    join(root, '命名测试.txt'),
    [
      '1-1 客厅 内 日',
      '人物：甲、乙',
      '△ 甲坐在沙发上，手拿信封。',
      '乙：你好。',
      '1-2 客厅 内 日',
      '人物：甲',
      '△ 甲起身。',
      '2-1 卧室 内 夜',
      '人物：乙',
      '△ 乙躺下。'
    ].join('\n'),
    'utf8'
  );
  return { root, put };
}

test('命名方案：按剧本场次补全角色、场景与物品前缀并保留妆造', async (t) => {
  const { root, put } = await workspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  await put('角色图/甲.png');
  await put('角色图/乙 · 蓝衣.png');
  await put('场景图/客厅-日.png');
  await put('场景图/卧室-夜.png');
  await put('物品图/信封.png');
  const report = await buildAssetNamingPlan(root, '命名测试.txt');
  const byPath = new Map(report.items.map((item) => [item.relativePath, item]));
  assert.equal(byPath.get('角色图/甲.png')?.newRelativePath, '角色图/1-1！1-2 甲.png');
  assert.equal(byPath.get('角色图/乙 · 蓝衣.png')?.newRelativePath, '角色图/1-1 2-1 乙 · 蓝衣.png');
  assert.equal(byPath.get('场景图/客厅-日.png')?.newRelativePath, '场景图/1-1！1-2 客厅 · 日.png');
  assert.equal(byPath.get('场景图/卧室-夜.png')?.newRelativePath, '场景图/2-1 卧室 · 夜.png');
  assert.equal(byPath.get('物品图/信封.png')?.newRelativePath, '物品图/1-1 信封.png');
  assert.equal(report.rename, 5);
  assert.equal(report.conflicts, 0);
});

test('命名方案：保留旧场次范围与闪回编号，可两阶段改名', async (t) => {
  const { root, put } = await workspace();
  t.after(() => rm(root, { recursive: true, force: true }));
  await put('角色图/1-1（闪回2）甲 · 旧衣.png');
  await put('场景图/1-1！1-2 客厅 日.png');
  const report = await buildAssetNamingPlan(root, '命名测试.txt');
  const byPath = new Map(report.items.map((item) => [item.relativePath, item]));
  assert.equal(byPath.get('角色图/1-1（闪回2）甲 · 旧衣.png')?.newRelativePath, '角色图/1-1（闪回2） 甲 · 旧衣.png');
  assert.equal(byPath.get('场景图/1-1！1-2 客厅 日.png')?.newRelativePath, '场景图/1-1！1-2 客厅 · 日.png');
  const result = await applyAssetNamingPlan(root, report, rename);
  assert.equal(result.renamed, 2);
  assert.equal((await readFile(join(root, '角色图/1-1（闪回2） 甲 · 旧衣.png'))).length, png.length);
  await assert.rejects(readFile(join(root, '角色图/1-1（闪回2）甲 · 旧衣.png')));
});
