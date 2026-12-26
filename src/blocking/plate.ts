import { execFile, type ExecFileOptions } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { crc32, inflate } from 'node:zlib';
import { sha256Hex } from '../shared/crypto.ts';
import { assertCondition, JiangxuError } from '../shared/errors.ts';
import type { ShotPlan } from '../shared/types.ts';

const run = promisify(execFile);
const decompress = promisify(inflate);
const plateDir = '匠序/站位净图';
const width = 1280;
const height = 960;
const maxBytes = 8 * 1024 * 1024;

type PlateOptions = {
  signal?: AbortSignal;
  execute?: (file: string, args: string[], options: ExecFileOptions) => Promise<unknown>;
};

// Never resolve executable Python from the project or search parent directories.
async function renderer() {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = await realpath(resolve(here, basename(here) === 'dist' ? '..' : '../..'));
  const script = join(root, 'scripts', 'render-plate.py');
  try {
    assertCondition(relative(script, await realpath(script)) === '', 'BLOCKING_ERROR', '站位渲染脚本路径异常');
    return { script, digest: sha256Hex(await readFile(script)) };
  } catch (err) {
    throw new JiangxuError('BLOCKING_ERROR', '站位渲染脚本缺失或不可用，请检查匠序安装包。', undefined, err);
  }
}

async function checkDirectory(path: string) {
  const stat = await lstat(path);
  assertCondition(
    stat.isDirectory() && !stat.isSymbolicLink() && relative(path, await realpath(path)) === '',
    'WORKSPACE_ACCESS_DENIED',
    '站位净图目录不是普通目录或包含越界链接。'
  );
}

async function outputDirectory(root: string) {
  // Do not recursively mkdir through an unchecked 匠序 junction.
  let dir = root;
  for (const part of plateDir.split('/')) {
    dir = join(dir, part);
    try {
      await mkdir(dir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    await checkDirectory(dir);
  }
  return dir;
}

async function readImage(path: string): Promise<Buffer | undefined> {
  const stat = await lstat(path);
  const denial = '站位净图不能是链接、共享硬链接或特殊文件。';
  assertCondition(
    stat.isFile() && stat.nlink === 1 && !relative(path, await realpath(path)),
    'WORKSPACE_ACCESS_DENIED',
    denial
  );
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const current = await file.stat();
    assertCondition(
      current.isFile() && current.nlink === 1 && current.dev === stat.dev && current.ino === stat.ino,
      'WORKSPACE_ACCESS_DENIED',
      denial
    );
    if (current.size < 57 || current.size > maxBytes) return;
    return await file.readFile();
  } finally {
    await file.close();
  }
}

// The script emits non-interlaced RGB8. Check the complete image, not just its signature.
async function validPng(bytes: Buffer): Promise<boolean> {
  if (
    bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    bytes.toString('ascii', 12, 16) !== 'IHDR' ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.readUInt32BE(16) !== width ||
    bytes.readUInt32BE(20) !== height ||
    bytes.subarray(24, 29).toString('hex') !== '0802000000'
  )
    return false;
  const blocks: Buffer[] = [];
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(pos);
    const end = pos + 8 + size;
    if (end + 4 > bytes.length || crc32(bytes.subarray(pos + 4, end)) !== bytes.readUInt32BE(end)) return false;
    const type = bytes.toString('ascii', pos + 4, pos + 8);
    if (type === 'IDAT') blocks.push(bytes.subarray(pos + 8, end));
    pos = end + 4;
    if (type === 'IEND') {
      if (size || pos !== bytes.length || !blocks.length) return false;
      const stride = width * 3 + 1;
      try {
        const raw = await decompress(Buffer.concat(blocks), { maxOutputLength: height * stride });
        if (raw.length !== height * stride) return false;
        for (let i = 0; i < raw.length; i += stride) if (raw[i]! > 4) return false;
        return true;
      } catch {
        return false;
      }
    }
  }
  return false;
}

/** Explicit, optional action only. Neither planning nor module import requires Blender. */
export async function renderBlockingPlate(
  workspaceRoot: string,
  shot: Pick<ShotPlan, 'positions' | 'id'>,
  colors: Record<string, string>,
  opts: PlateOptions = {}
): Promise<{ relativePath: string; digest: string }> {
  const { signal } = opts;
  signal?.throwIfAborted();
  const names = Object.keys(shot.positions).sort();
  assertCondition(names.length, 'BLOCKING_ERROR', `镜头 ${shot.id} 没有入画人物站位，空镜或仅声段无需渲染净图。`);
  assertCondition(names.length <= 128, 'BLOCKING_ERROR', '单张站位净图最多支持 128 人。');
  const actors = names.map((name) => {
    const { x, y, z, angle, pose } = shot.positions[name]!;
    assertCondition(
      [x, y, z].every((n) => Number.isFinite(n) && Math.abs(n) <= 10000) && Number.isFinite(angle),
      'BLOCKING_ERROR',
      `${name} 的站位坐标或面向角度无效。`
    );
    const posture = typeof pose === 'string' && pose.match(/[站坐跪蹲躺卧趴]/)?.[0];
    assertCondition(posture, 'BLOCKING_ERROR', `${name} 的姿态无法渲染，请使用站、坐、跪、蹲或躺。`);
    const color = colors[name];
    return {
      x,
      y,
      z,
      angle: ((angle % 360) + 360) % 360,
      pose: posture === '卧' ? '躺' : posture,
      color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color.toUpperCase() : '#888888'
    };
  });
  const input = { width, height, actors };
  const { script, digest: rendererDigest } = await renderer();
  const key = sha256Hex({ version: 1, rendererDigest, input });
  const dir = await outputDirectory(await realpath(workspaceRoot));
  // Pin both the geometry/renderer and the bytes, without a mutable cache index.
  const match = new RegExp(`^${key}-([a-f0-9]{64})\\.png$`);
  for (const name of await readdir(dir)) {
    const digest = match.exec(name)?.[1];
    if (!digest) continue;
    const image = await readImage(join(dir, name));
    if (image && sha256Hex(image) === digest && (await validPng(image))) {
      signal?.throwIfAborted();
      return { relativePath: `${plateDir}/${name}`, digest };
    }
  }

  signal?.throwIfAborted();
  const staging = await mkdtemp(join(dir, '.plate-'));
  try {
    await checkDirectory(staging);
    const json = join(staging, 'input.json');
    const png = join(staging, 'result.png');
    await writeFile(json, JSON.stringify(input), { flag: 'wx', mode: 0o600 });
    const args = [
      '--background',
      '--factory-startup',
      '--disable-autoexec',
      '--offline-mode',
      '--python-exit-code',
      '1',
      '--python',
      script,
      '--',
      json,
      png
    ];
    try {
      signal?.throwIfAborted();
      await (opts.execute ?? run)(process.env.BLENDER?.trim() || 'blender', args, {
        cwd: staging,
        shell: false,
        windowsHide: true,
        timeout: 180_000,
        signal
      });
    } catch (err) {
      signal?.throwIfAborted();
      const error = err as NodeJS.ErrnoException & { killed?: boolean };
      const reason =
        error.code === 'ENOENT'
          ? '未找到 Blender，请安装 Blender 5.x 并将其加入 PATH，或将 BLENDER 环境变量设为可执行文件路径。'
          : error.killed
            ? 'Blender 站位净图渲染超时。'
            : `Blender 站位净图渲染失败：${error.message.slice(-300)}`;
      throw new JiangxuError('BLOCKING_ERROR', reason, undefined, err);
    }
    signal?.throwIfAborted();
    await checkDirectory(staging);
    const image = await readImage(png).catch((err) => {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      return undefined;
    });
    assertCondition(image && (await validPng(image)), 'BLOCKING_ERROR', 'Blender 未输出有效的站位净图 PNG。');
    const digest = sha256Hex(image);
    const name = `${key}-${digest}.png`;
    await checkDirectory(dir);
    signal?.throwIfAborted();
    await rename(png, join(dir, name));
    return { relativePath: `${plateDir}/${name}`, digest };
  } finally {
    await checkDirectory(staging);
    await rm(staging, { recursive: true, force: true, maxRetries: 3 });
  }
}
