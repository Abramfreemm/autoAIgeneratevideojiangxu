import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile, realpath, lstat } from 'node:fs/promises';
import { join, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { sha256Hex } from '../shared/crypto.ts';
import { JiangxuError } from '../shared/errors.ts';
import { detectMediaFormat, isTrustedMediaUrl } from '../shared/media-domains.ts';

const execFileAsync = promisify(execFile);

const FFMPEG_EXE = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
/** Seek back from the end: last frame first, then earlier frames until one is usable. */
const TAIL_OFFSETS = [0, 0.2, 0.5, 1.0, 1.5, 2.0, 3.0, 5.0, 8.0];

/** Seconds of video duration, used to widen the backward search on long clips. */
async function probeVideoDuration(executable: string, videoPath: string): Promise<number | undefined> {
  try {
    const result = await execFileAsync(executable, ['-hide_banner', '-i', videoPath], {
      windowsHide: true,
      timeout: 30_000
    });
    return parseDuration(String(result.stderr));
  } catch (err) {
    const stderr = (err as { stderr?: string | Buffer }).stderr;
    return stderr ? parseDuration(String(stderr)) : undefined;
  }
}

function parseDuration(output: string): number | undefined {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
  if (!match) return undefined;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** Search from the last frame backwards; widen to 80% of the clip for long black tails. */
function tailOffsets(duration?: number): number[] {
  if (!duration) return TAIL_OFFSETS;
  const limit = Math.min(20, duration * 0.8);
  const dynamic = [0.25, 0.4, 0.6, 0.8].map((share) => Number((duration * share).toFixed(1)));
  return [...new Set([...TAIL_OFFSETS, ...dynamic].filter((offset) => offset <= limit))].sort((a, b) => a - b);
}

/** Bundled ffmpeg shipped with the plugin, so extraction works without a system install. */
function bundledFfmpegCandidates(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  return [
    join(here, 'ffmpeg', FFMPEG_EXE),
    join(here, '..', 'ffmpeg', FFMPEG_EXE),
    join(here, '..', 'vendor', 'ffmpeg', 'win32-x64', FFMPEG_EXE),
    join(here, '..', '..', 'vendor', 'ffmpeg', 'win32-x64', FFMPEG_EXE),
    join(process.cwd(), 'vendor', 'ffmpeg', 'win32-x64', FFMPEG_EXE)
  ];
}

export function bundledFfmpegPath(): string | undefined {
  return bundledFfmpegCandidates().find((candidate) => existsSync(candidate));
}

/** Explicit path wins; otherwise use the bundled binary; fall back to PATH/env. */
const fpsModeSupport = new Map<string, Promise<boolean>>();
/** -fps_mode exists from ffmpeg 5.1; older (smaller bundled) builds use -vsync passthrough. */
function supportsFpsMode(executable: string): Promise<boolean> {
  let cached = fpsModeSupport.get(executable);
  if (!cached) {
    cached = execFileAsync(executable, ['-hide_banner', '-version'], { windowsHide: true, timeout: 15_000 })
      .then(({ stdout }) => {
        const match = /ffmpeg version n?(\d+)\.(\d+)/i.exec(String(stdout));
        if (!match) return true;
        const major = Number(match[1]);
        const minor = Number(match[2]);
        return major > 5 || (major === 5 && minor >= 1);
      })
      .catch(() => true);
    fpsModeSupport.set(executable, cached);
  }
  return cached;
}

export function resolveFfmpegPath(configured?: string): string {
  const value = configured?.trim();
  if (value && value !== 'ffmpeg' && value !== FFMPEG_EXE) return value;
  const bundled = bundledFfmpegPath();
  if (bundled) return bundled;
  if (value) return value;
  return process.env.JIANGXU_FFMPEG?.trim() || 'ffmpeg';
}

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
    await mkdir(current).catch((err) => {
      if (err.code !== 'EEXIST') throw err;
    });
    const entry = await lstat(current);
    if (!entry.isDirectory() || entry.isSymbolicLink())
      throw new JiangxuError('WORKSPACE_ACCESS_DENIED', '输出目录不可为链接');
    resolveInsideWorkspace(canonicalRoot, await realpath(current));
  }
  return target;
}

async function saveMedia(path: string, bytes: Buffer) {
  try {
    await writeFile(path, bytes, { flag: 'wx' });
  } catch (err) {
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
  ffmpegPath?: string,
  tailFileName?: string
): Promise<TailFrameExtractionResult> {
  const executable = resolveFfmpegPath(ffmpegPath);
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

    const fpsMode = await supportsFpsMode(executable);
    const duration = await probeVideoDuration(executable, videoPath);
    const offsets = tailOffsets(duration);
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
        ...(fpsMode ? ['-fps_mode', 'passthrough'] : ['-vsync', 'passthrough']),
        '-update',
        '1',
        '-y',
        outPath
      ];
      try {
        await execFileAsync(executable, args, { windowsHide: true, timeout: 120_000 });
        const frameCheck = await execFileAsync(
          executable,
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
          throw new Error(offset === 0 ? '尾帧近乎全黑或纯色' : `向前 ${offset} 秒的帧仍近乎全黑或纯色`);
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
    const errno = (lastError as NodeJS.ErrnoException | undefined)?.code;
    const missingFfmpeg = errno === 'ENOENT';
    const shown = lastError instanceof Error ? lastError.message.slice(-200) : String(lastError);
    throw new JiangxuError(
      'CONTINUITY_EXTRACT_ERROR',
      missingFfmpeg
        ? `尾帧提取失败：找不到可用的 ffmpeg（应使用插件内置的 vendor/ffmpeg/win32-x64/ffmpeg.exe，或设置 JIANGXU_FFMPEG）：${shown}`
        : `尾帧提取失败（已从片尾向前查找最多 ${offsets.at(-1) ?? TAIL_OFFSETS.at(-1)} 秒，仍为黑帧、纯色或读取失败）：${shown}`
    );
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function withQuery(url: string, suffix: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${suffix}`;
}

function cdnDuration(info: unknown): number | undefined {
  const root = (info && typeof info === 'object' ? ((info as Record<string, unknown>).data ?? info) : undefined) as
    Record<string, unknown> | undefined;
  if (!root) return undefined;
  const format = root.format as Record<string, unknown> | undefined;
  const streams = Array.isArray(root.streams) ? (root.streams as Array<Record<string, unknown>>) : [];
  const raw = format?.duration ?? streams[0]?.duration;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/**
 * Capture the tail frame through the Lingju media CDN (Qiniu vframe): read the
 * clip duration with avinfo, then fetch only a small JPEG frame at the final
 * timestamp, searching backwards when the end is black or a flat color.
 * This avoids downloading the whole MP4 and works without platform frame APIs.
 */
export async function extractTailFrameFromCdn(
  videoUrl: string,
  workspaceRoot: string,
  planDir: string,
  opts: {
    signal?: AbortSignal;
    ffmpegPath?: string;
    fetchImpl?: typeof fetch;
    extraAllowedHosts?: readonly string[];
    tailFrameName?: string;
  } = {}
): Promise<TailFrameExtractionResult> {
  if (!isTrustedMediaUrl(videoUrl, opts.extraAllowedHosts ?? [])) {
    throw new JiangxuError('MEDIA_UNTRUSTED_DOMAIN', '前段视频地址不在灵矩受信任域名白名单内');
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeout = () =>
    opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000);
  const infoRes = await fetchImpl(withQuery(videoUrl, 'avinfo'), { redirect: 'error', signal: timeout() });
  if (infoRes.status !== 200) throw new Error(`CDN avinfo HTTP ${infoRes.status}`);
  const duration = cdnDuration(await infoRes.json());
  if (!duration) throw new Error('CDN avinfo 未返回视频时长');

  const executable = resolveFfmpegPath(opts.ffmpegPath);
  const targetDir = await prepareDirectory(workspaceRoot, planDir);
  const tmpDir = await mkdtemp(join(targetDir, 'tail-cdn-'));
  try {
    for (const offset of tailOffsets(duration)) {
      const timestamp = Math.min(duration - 0.05, Math.max(0, duration - Math.max(offset, 0.1)));
      if (timestamp <= 0) continue;
      let response: Response;
      try {
        response = await fetchImpl(withQuery(videoUrl, `vframe/jpg/offset/${timestamp.toFixed(2)}`), {
          redirect: 'error',
          signal: timeout()
        });
      } catch {
        continue;
      }
      if (response.status !== 200) continue;
      if (!/^image\//i.test(response.headers.get('content-type') ?? '')) continue;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length < 512 || bytes.length > 8 * 1024 * 1024) continue;

      const jpegPath = join(tmpDir, `frame-${offset}.jpg`);
      await writeFile(jpegPath, bytes);
      const gray = (await execFileAsync(
        executable,
        ['-nostdin', '-v', 'error', '-i', jpegPath, '-vf', 'scale=24:24,format=gray', '-f', 'rawvideo', '-'],
        { windowsHide: true, timeout: 30_000, encoding: 'buffer' }
      )) as unknown as { stdout: Buffer };
      const raw = gray.stdout;
      if (!raw || raw.length !== 576) continue;
      const maxVal = Math.max(...raw);
      const minVal = Math.min(...raw);
      if (maxVal <= 20 || maxVal - minVal <= 10) continue;

      const pngPath = join(tmpDir, `frame-${offset}.png`);
      await execFileAsync(executable, ['-nostdin', '-v', 'error', '-i', jpegPath, '-frames:v', '1', '-y', pngPath], {
        windowsHide: true,
        timeout: 30_000
      });
      const pngBytes = await readFile(pngPath);
      const digest = sha256Hex(pngBytes);
      const rawName = opts.tailFrameName
        ? sanitizeFileName(opts.tailFrameName, `tail-frame-${digest.slice(0, 12)}.png`)
        : `tail-frame-${digest.slice(0, 12)}.png`;
      const finalName = /\.png$/i.test(rawName) ? rawName : `${rawName}.png`;
      const finalAbs = join(targetDir, finalName);
      await saveMedia(finalAbs, pngBytes);
      return {
        relativePath: toWorkspaceRelative(workspaceRoot, finalAbs),
        digest,
        offsetSeconds: offset
      };
    }
    throw new Error('CDN 帧均为黑帧、纯色或不可用');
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
  // Preferred: CDN-side frame capture (tiny JPEG, no full-video download, no local decode of the MP4).
  try {
    return await extractTailFrameFromCdn(videoUrl, workspaceRoot, planDir, opts);
  } catch {
    /* fall through to full download + bundled ffmpeg extraction */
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
  const result = await extractTailFrameFromBuffer(buffer, workspaceRoot, planDir, opts.ffmpegPath, opts.tailFrameName);
  return { ...result, videoRelativePath };
}
