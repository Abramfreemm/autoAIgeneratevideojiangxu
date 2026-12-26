import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { renderBlockingPlate } from '../../src/blocking/plate.ts';
import { sha256Hex } from '../../src/shared/crypto.ts';

async function workspace(t: TestContext) {
  const parent = await mkdtemp(join(tmpdir(), 'jiangxu-plate-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, '临时 工程');
  await mkdir(root);
  return root;
}

// Generate an actual RGB8 PNG without an image dependency or a Blender process.
function fixture(value: number) {
  function chunk(type: string, data: Buffer) {
    const bytes = Buffer.alloc(12 + data.length);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1280);
  header.writeUInt32BE(960, 4);
  header.set([8, 2], 8);
  const pixels = Buffer.alloc((1280 * 3 + 1) * 960);
  pixels.fill(value, 1, 256);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const png = fixture(148);
const actor = { x: 1, y: -1, z: 0.49, angle: -90, pose: '躺' };
const shot = { id: '../镜头一', positions: { 甲: actor } };
const colors = { 甲: '#e31525' };
const render = async (_file: string, args: string[]) => writeFile(args.at(-1)!, png);

test('显式调用以纯 JSON 传递站位，禁用自动脚本，不将人物名、镜号或工程数据拼成命令', async (t) => {
  const root = await workspace(t);
  const who = `"; --python-expr 'fail()' #人名`;
  const input = { id: shot.id, positions: { [who]: { ...actor, at: '病床' } } };
  const signal = new AbortController().signal;
  let invocation = false;
  const result = await renderBlockingPlate(
    root,
    input,
    { [who]: colors.甲 },
    {
      signal,
      async execute(file, args, options) {
        invocation = true;
        assert.equal(file, process.env.BLENDER?.trim() || 'blender');
        assert.equal(options.shell, false);
        assert.equal(options.signal, signal);
        assert.deepEqual(args.slice(0, -4), [
          '--background',
          '--factory-startup',
          '--disable-autoexec',
          '--offline-mode',
          '--python-exit-code',
          '1',
          '--python'
        ]);
        assert.equal(args.at(-4), await realpath(new URL('../../scripts/render-plate.py', import.meta.url)));
        assert.equal(args.at(-3), '--');
        assert.equal(args.join(' ').includes(who), false);
        const spec = JSON.parse(await readFile(args.at(-2)!, 'utf8'));
        assert.deepEqual(spec.actors, [{ ...actor, angle: 270, color: '#E31525' }]);
        await render(file, args);
      }
    }
  );
  assert.ok(invocation);
  assert.match(result.relativePath, /^匠序\/站位净图\/[a-f0-9]{64}-[a-f0-9]{64}\.png$/);
  const absolute = join(root, result.relativePath);
  assert.deepEqual(await readFile(absolute), png);
  assert.equal(result.digest, sha256Hex(png));
  assert.deepEqual(await readdir(dirname(absolute)), [basename(absolute)]);
});

test('净图跨镜复用，按几何、朝向、姿态及在场色卡失效，拒绝复用被替换的有效 PNG', async (t) => {
  const root = await workspace(t);
  let runs = 0;
  async function execute(file: string, args: string[]) {
    runs++;
    await render(file, args);
  }
  const first = await renderBlockingPlate(root, shot, colors, { execute });
  const other = { id: '另一个镜头', positions: { 甲: { ...actor, at: '另一场景', angle: 270 } } };
  assert.deepEqual(await renderBlockingPlate(root, other, { 甲: '#E31525', 乙: '#000000' }, { execute }), first);
  assert.equal(runs, 1);
  await writeFile(join(root, first.relativePath), fixture(53));
  assert.deepEqual(await renderBlockingPlate(root, shot, colors, { execute }), first);
  assert.equal(runs, 2);
  assert.deepEqual(await readFile(join(root, first.relativePath)), png);
  const paths = new Set([first.relativePath]);
  for (const patch of [{ x: 3 }, { z: 0 }, { angle: 180 }, { pose: '坐' }]) {
    const updated = { ...shot, positions: { 甲: { ...actor, ...patch } } };
    paths.add((await renderBlockingPlate(root, updated, colors, { execute })).relativePath);
  }
  paths.add((await renderBlockingPlate(root, shot, { 甲: '#2363E8' }, { execute })).relativePath);
  assert.equal(paths.size, 6);
  assert.equal(runs, 7);
});

test('空镜和非法坐标不执行，不创建目录；找不到 Blender 时给出可操作的中文提示', async (t) => {
  const root = await workspace(t);
  let calls = 0;
  async function execute() {
    calls++;
    throw Object.assign(new Error('not found'), { code: 'ENOENT' });
  }
  await assert.rejects(renderBlockingPlate(root, { ...shot, positions: {} }, {}, { execute }), /没有入画人物/);
  const bad = { ...shot, positions: { 甲: { ...actor, y: Infinity } } };
  await assert.rejects(renderBlockingPlate(root, bad, colors, { execute }), /坐标/);
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(root), []);
  await assert.rejects(renderBlockingPlate(root, shot, colors, { execute }), /未找到 Blender.*PATH.*BLENDER/);
  assert.equal(calls, 1);
  assert.deepEqual(await readdir(join(root, '匠序/站位净图')), []);
});

test('缺输出、截断、CRC 错误、取消时清理临时 JSON 和渲染结果', async (t) => {
  const root = await workspace(t);
  const corrupt = Buffer.from(png);
  corrupt[45] = 1;
  for (const image of [undefined, png.subarray(0, -8), corrupt]) {
    await assert.rejects(
      renderBlockingPlate(root, shot, colors, {
        async execute(_, args) {
          if (image) await writeFile(args.at(-1)!, image);
        }
      }),
      /未输出有效.*PNG/
    );
  }
  const ctrl = new AbortController();
  await assert.rejects(
    renderBlockingPlate(root, shot, colors, {
      signal: ctrl.signal,
      async execute(file, args) {
        await render(file, args);
        ctrl.abort();
      }
    }),
    { name: 'AbortError' }
  );
  assert.deepEqual(await readdir(join(root, '匠序/站位净图')), []);
});

test('不沿已有目录链接在工作区外建目录', async (t) => {
  const root = await workspace(t);
  const outside = join(dirname(root), 'outside');
  await mkdir(outside);
  await symlink(outside, join(root, '匠序'), 'junction');
  await assert.rejects(renderBlockingPlate(root, shot, colors, { execute: render }), {
    code: 'WORKSPACE_ACCESS_DENIED'
  });
  assert.deepEqual(await readdir(outside), []);
});

test('拒绝读取或发布硬链接净图，保留外部文件', async (t) => {
  const root = await workspace(t);
  const outside = join(dirname(root), 'outside.png');
  await writeFile(outside, png);
  await assert.rejects(
    renderBlockingPlate(root, shot, colors, {
      async execute(_, args) {
        await link(outside, args.at(-1)!);
      }
    }),
    { code: 'WORKSPACE_ACCESS_DENIED' }
  );
  const result = await renderBlockingPlate(root, shot, colors, { execute: render });
  await link(join(root, result.relativePath), join(dirname(root), 'second.png'));
  await assert.rejects(renderBlockingPlate(root, shot, colors, { execute: render }), {
    code: 'WORKSPACE_ACCESS_DENIED'
  });
  assert.deepEqual(await readFile(outside), png);
});
