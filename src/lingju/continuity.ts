import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile, realpath, lstat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { sha256Hex } from '../shared/crypto.ts';
import { JiangxuError } from '../shared/errors.ts';
import { detectMediaFormat, isTrustedMediaUrl } from '../shared/media-domains.ts';

const execFileAsync = promisify(execFile);

export interface TailFrameExtractionResult {
  relativePath: string;
  digest: string;
  offsetSeconds: number;
  videoRelativePath?: string;
}

function resolveInsideWorkspace(workspaceRoot: string, relPath: string): string {
  const root = resolve(workspaceRoot);
  const target = resolve(root, relPath);
  if (target !== root && !target.startsWith(root + sep)) {
    throw new JiangxuError('WORKSPACE_ACCESS_DENIED', `文件越出工作区边界：${relPath}`);
  }
  return target;
}

async function prepareDirectory(workspaceRoot: string, planDir: string) {
  const target = resolveInsideWorkspace(workspaceRoot, planDir);
  const canonicalRoot = await realpath(workspaceRoot);
  let current = resolve(workspaceRoot);
  for (const part of toWorkspaceRelative(workspaceRoot, target).split('/').filter(Boolean)) {
    current = join(current, part);
    await mkdir(current).catch((err) => { if (err.code !== 'EEXIST') throw err; });
    const entry = await lstat(current);
    if (!entry.isDirectory() || entry.isSymbolicLink()) throw new JiangxuError('WORKSPACE_ACCESS_DENIED', '输出目录不可为链接');
    resolveInsideWorkspace(canonicalRoot, await realpath(current));
  }
  return target;
}

async function saveMedia(path: string, bytes: Buffer) {
  try { await writeFile(path, bytes, { flag: 'wx' }); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    const existing = await lstat(path);
    if (!existing.isFile() || existing.size !== bytes.length || sha256Hex(await readFile(path)) !== sha256Hex(bytes)) {
      throw new JiangxuError('CONTINUITY_EXTRACT_ERROR', '已有不同内容的同名文件，已保留原文件，请改用新输出目录');
    }
  }
}

function toWorkspaceRelative(workspaceRoot: string, absPath: string): string {
  const root = resolve(workspaceRoot);
  return absPath.slice(root.length + 1).replaceAll('\\', '/');
}

function sanitizeFileName(name: string, fallback: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return cleaned || fallback;
}

export async function extractTailFrameFromBuffer(
  videoBuffer: Buffer,
  workspaceRoot: string,
  planDir: string,
  ffmpegPath = process.env.JIANGXU_FFMPEG || 'ffmpeg',
  tailFileName?: string
): Promise<TailFrameExtractionResult> {
  const targetDir = await prepareDirectory(workspaceRoot, planDir);
  const tmpDir = await mkdtemp(join(targetDir, 'tail-'));
  const videoPath = join(tmpDir, 'source.mp4');

  try {
    await pipeline(
      (async function* () {
        yield videoBuffer;
      })(),
      createWriteStream(videoPath, { flags: 'wx' })
    );

    const offsets = [0, 0.2, 0.5, 1.0];
    let lastError: unknown;
    for (const offset of offsets) {
      const outPath = join(tmpDir, `tail-${offset}.png`);
      const args = [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-protocol_whitelist',
        'file',
        '-sseof',
        offset === 0 ? '-0.1' : `-${offset}`,
        '-i',
        videoPath,
        '-an',
        '-map',
        '0:v:0',
        // Preserve the actual last frame on the first pass. On a black end,
        // take ONE frame at the earlier timestamp instead of decoding to EOF again.
        ...(offset > 0 ? ['-frames:v', '1'] : []),
        '-fps_mode',
        'passthrough',
        '-update',
        '1',
        '-y',
        outPath
      ];
      try {
        await execFileAsync(ffmpegPath, args, { windowsHide: true, timeout: 120_000 });
        const frameCheck = await execFileAsync(
          ffmpegPath,
          ['-nostdin', '-v', 'error', '-i', outPath, '-vf', 'scale=24:24,format=gray', '-f', 'rawvideo', '-'],
          { windowsHide: true, timeout: 60_000, encoding: 'buffer' }
        );
        const raw = frameCheck.stdout;
        if (!raw || raw.length !== 576) {
          throw new Error('尾帧尺寸异常');
        }
        const maxVal = Math.max(...raw);
        const minVal = Math.min(...raw);
        if (maxVal <= 20 || maxVal - minVal <= 10) {
          throw new Error('尾帧近乎全黑或纯色');
        }
        const bytes = await readFile(outPath);
        const digest = sha256Hex(bytes);
        const rawName = tailFileName
          ? sanitizeFileName(tailFileName, `tail-frame-${digest.slice(0, 12)}.png`)
          : `tail-frame-${digest.slice(0, 12)}.png`;
        const finalName = /\.png$/i.test(rawName) ? rawName : `${rawName}.png`;
        const finalAbs = join(targetDir, finalName);
        await saveMedia(finalAbs, bytes);
        const relPath = toWorkspaceRelative(workspaceRoot, finalAbs);
        return {
          relativePath: relPath,
          digest,
          offsetSeconds: offset
        };
      } catch (err) {
        lastError = err;
      }
    }
    throw new JiangxuError(
      'CONTINUITY_EXTRACT_ERROR',
      `尾帧提取失败（可能为黑帧、纯色、下载失败或未安装 ffmpeg）：${lastError instanceof Error ? lastError.message.slice(-200) : String(lastError)}`
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function downloadAndExtractTailFrame(
  videoUrl: string,
  workspaceRoot: string,
  planDir: string,
  opts: {
    signal?: AbortSignal;
    ffmpegPath?: string;
    fetchImpl?: typeof fetch;
    extraAllowedHosts?: readonly string[];
    videoFileName?: string;
    tailFrameName?: string;
  } = {}
): Promise<TailFrameExtractionResult> {
  if (!isTrustedMediaUrl(videoUrl, opts.extraAllowedHosts ?? [])) {
    throw new JiangxuError('MEDIA_UNTRUSTED_DOMAIN', '前段视频地址不在灵矩受信任域名白名单内');
  }
  const signal = opts.signal
    ? AbortSignal.any([opts.signal, AbortSignal.timeout(120_000)])
    : AbortSignal.timeout(120_000);
  let response: Response;
  try {
    response = await (opts.fetchImpl ?? fetch)(videoUrl, { redirect: 'error', signal });
  } catch (err) {
    throw new JiangxuError('CONTINUITY_EXTRACT_ERROR', '下载前段成片失败', undefined, err);
  }
  if (response.status !== 200 || !response.body || response.redirected || response.headers.has('content-range')) {
    throw new JiangxuError('CONTINUITY_EXTRACT_ERROR', `前段成片不可下载（HTTP ${response.status}）`);
  }
  const maxBytes = 512 * 1024 * 1024;
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > maxBytes) {
    throw new JiangxuError('CONTINUITY_EXTRACT_ERROR', '前段成片超过 512 MiB 上限');
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new JiangxuError('CONTINUITY_EXTRACT_ERROR', '前段成片超过 512 MiB 上限');
    }
    chunks.push(chunk);
  }
  const buffer = Buffer.concat(chunks);
  if (detectMediaFormat(buffer).category !== 'video' || (declared > 0 && declared !== total)) {
    throw new JiangxuError('CONTINUITY_EXTRACT_ERROR', '下载内容不是完整视频，请重新核对前段成片');
  }
  let videoRelativePath: string | undefined;
  if (opts.videoFileName) {
    const targetDir = await prepareDirectory(workspaceRoot, planDir);
    const videoAbs = join(targetDir, sanitizeFileName(opts.videoFileName, 'video.mp4'));
    await saveMedia(videoAbs, buffer);
    videoRelativePath = toWorkspaceRelative(workspaceRoot, videoAbs);
  }
  const result = await extractTailFrameFromBuffer(
    buffer,
    workspaceRoot,
    planDir,
    opts.ffmpegPath,
    opts.tailFrameName
  );
  return { ...result, videoRelativePath };
}
