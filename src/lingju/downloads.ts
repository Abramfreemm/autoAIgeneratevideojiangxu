import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { copyFile, link, lstat, mkdir, open, realpath, unlink, type FileHandle } from 'node:fs/promises';
import { join, relative, win32 } from 'node:path';
import { sha256Hex } from '../shared/crypto.ts';
import { detectMediaFormat, isTrustedMediaUrl } from '../shared/media-domains.ts';
import type { VideoJobRecord } from '../shared/types.ts';
import type { StudioRepository } from '../storage/repository.ts';

export interface DownloadReport {
  downloaded: number;
  skipped: number;
  failed: number;
  items: Array<{
    requestId: string;
    shotId: string;
    status: 'downloaded' | 'skipped' | 'failed';
    relativePath?: string;
    error?: string;
  }>;
}

interface DownloadOptions {
  workspaceRoot: string;
  outputDir: string;
  jobs: VideoJobRecord[];
  repository: StudioRepository;
  fetchImpl?: typeof fetch;
  extraAllowedHosts?: readonly string[];
  signal?: AbortSignal;
}

const MAX_BYTES = 512 * 1024 * 1024;
const TIMEOUT_MS = 120_000;
const HEADER_BYTES = 12;

// Only these messages may reach the caller. Fetch errors may contain signed CDN URLs.
class DownloadError extends Error {}

async function checkDirectory(dir: string): Promise<void> {
  if (!(await lstat(dir)).isDirectory() || relative(dir, await realpath(dir)) !== '') {
    throw new DownloadError('输出目录不是工程内的普通目录，已拒绝链接或重定向');
  }
}

async function episodeDirectory(root: string, outputDir: string, episode: number): Promise<string> {
  const parts = outputDir.split(/[\\/]/).filter((part) => part && part !== '.');
  if (!outputDir.trim() || win32.isAbsolute(outputDir) || parts.some((part) => /[<>:"|?*\x00-\x1f]|[. ]$/.test(part))) {
    throw new DownloadError('输出目录必须是工程内的相对路径');
  }
  if (!Number.isSafeInteger(episode) || episode < 1) throw new DownloadError('任务集数无效');
  // Never recursively create a subtree through a pre-existing symlink or Windows junction.
  let dir = root;
  for (const part of [...parts, `第${episode}集`]) {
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

function version(job: VideoJobRecord): string {
  return sha256Hex([
    job.ownerScope,
    job.projectId,
    job.episode,
    job.shotId,
    job.taskId,
    job.requestId,
    job.fingerprint
  ]);
}

function fileStem(job: VideoJobRecord): string {
  const safe = (s: string) =>
    Array.from(s.replace(/[^\p{L}\p{N}_-]/gu, '_'))
      .slice(0, 24)
      .join('');
  return `${safe(job.shotId)}-任务${safe(job.taskId || job.requestId)}-${version(job).slice(0, 20)}`;
}

async function currentJob(repository: StudioRepository, job: VideoJobRecord): Promise<VideoJobRecord> {
  const current = (await repository.getJob(job.requestId)) ?? job;
  if (version(current) !== version(job) || current.status !== 'succeeded' || current.videoUrl !== job.videoUrl) {
    throw new DownloadError('任务版本或状态已变化，请刷新后重试');
  }
  return { ...current };
}

// Only trust this downloader's exact receipt in the selected directory. The legacy
// tail-frame flow can point multiple versions to the very same <shot>-成片.mp4.
async function reusable(job: VideoJobRecord, relativeDir: string, dir: string, signal?: AbortSignal): Promise<boolean> {
  const path = job.videoLocalPath;
  const prefix = `${relativeDir}/${fileStem(job)}-`;
  if (!path?.startsWith(prefix)) return false;
  const match = /^([a-f0-9]{32})(?:-\d+)?\.(?:mp4|mov|webm)$/.exec(path.slice(prefix.length));
  if (!match) return false;
  const file = join(dir, path.slice(relativeDir.length + 1));
  try {
    const stat = await lstat(file);
    if (!stat.isFile() || stat.size < HEADER_BYTES || stat.size > MAX_BYTES) return false;
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file, { signal, end: stat.size - 1 })) hash.update(chunk);
    return hash.digest('hex').slice(0, 32) === match[1];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
}

function videoExtension(header: Buffer): string {
  try {
    const format = detectMediaFormat(header);
    // Still-image ISO BMFF files also contain 'ftyp' at offset 4.
    if (
      format.category === 'video' &&
      (format.extension !== '.mp4' ||
        /^(?:isom|iso[2-9]|mp4[12]|avc1|hvc1|hev1|dash|M4V |MSNV|F4V )$/.test(header.toString('latin1', 8, 12)))
    ) {
      return format.extension;
    }
  } catch {
    // The same error applies to empty, truncated and unrecognized headers.
  }
  throw new DownloadError('媒体文件头不是受支持的视频格式');
}

async function streamVideo(response: Response, file: FileHandle, signal: AbortSignal) {
  if (!response.ok || response.status !== 200 || !response.body || response.headers.has('content-range')) {
    throw new DownloadError(`未取得完整视频（HTTP ${response.status}）`);
  }
  const length = response.headers.get('content-length');
  if (length !== null && !/^\d+$/.test(length)) throw new DownloadError('视频长度声明无效');
  const declared = length === null ? undefined : Number(length);
  const tooLarge = '视频超过 512 MiB 上限';
  if (declared !== undefined && declared > MAX_BYTES) throw new DownloadError(tooLarge);

  let total = 0;
  let extension: string | undefined;
  const header = Buffer.alloc(HEADER_BYTES);
  const hash = createHash('sha256');
  await response.body.pipeTo(
    new WritableStream<Uint8Array>({
      async write(chunk) {
        if (total + chunk.byteLength > MAX_BYTES) throw new DownloadError(tooLarge);
        if (total < HEADER_BYTES) {
          header.set(chunk.subarray(0, HEADER_BYTES - total), total);
          if (total + chunk.byteLength >= HEADER_BYTES) extension = videoExtension(header);
        }
        total += chunk.byteLength;
        hash.update(chunk);
        await file.writeFile(chunk);
      }
    }),
    { signal }
  );
  if (!extension || (declared !== undefined && declared !== total) || (await file.stat()).size !== total) {
    throw new DownloadError('视频内容为空或长度不符，下载不完整');
  }
  return { extension, digest: hash.digest('hex').slice(0, 32) };
}

// A rename can silently replace a user's file. Publish a complete file with
// create-if-absent semantics, including on volumes that do not support hard links.
async function publish(temp: string, base: string, extension: string): Promise<string> {
  for (let n = 1; n <= 1000; n++) {
    const path = `${base}${n === 1 ? '' : `-${n}`}${extension}`;
    try {
      try {
        await link(temp, path);
      } catch (err) {
        if (!['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'ENOSYS'].includes((err as NodeJS.ErrnoException).code ?? ''))
          throw err;
        await copyFile(temp, path, constants.COPYFILE_EXCL);
      }
      return path;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
  throw new DownloadError('同名文件过多，未覆盖已有文件');
}

async function downloadOne(opts: DownloadOptions, input: VideoJobRecord, signal: AbortSignal) {
  if (!isTrustedMediaUrl(input.videoUrl!, opts.extraAllowedHosts))
    throw new DownloadError('视频地址不在受信任媒体域名内');
  signal.throwIfAborted();
  const job = await currentJob(opts.repository, input);
  const root = await realpath(opts.workspaceRoot);
  const dir = await episodeDirectory(root, opts.outputDir, job.episode);
  const relativeDir = relative(root, dir).replaceAll('\\', '/');
  if (await reusable(job, relativeDir, dir, signal))
    return { status: 'skipped' as const, relativePath: job.videoLocalPath };

  signal.throwIfAborted();
  const response = await (opts.fetchImpl ?? fetch)(job.videoUrl!, { redirect: 'error', credentials: 'omit', signal });
  const temp = join(dir, `.${randomUUID()}.part`);
  let staged = false;
  let published: string | undefined;
  try {
    signal.throwIfAborted();
    if (response.redirected || (response.url && response.url !== new URL(job.videoUrl!).href)) {
      throw new DownloadError('拒绝重定向的视频地址');
    }
    await checkDirectory(dir);
    const file = await open(temp, 'wx', 0o600);
    staged = true;
    const media = await streamVideo(response, file, signal).finally(() => file.close());
    await checkDirectory(dir);
    signal.throwIfAborted();
    published = await publish(temp, join(dir, `${fileStem(job)}-${media.digest}`), media.extension);
    await unlink(temp);
    staged = false;
    const relativePath = relative(root, published).replaceAll('\\', '/');
    const latest = await currentJob(opts.repository, job);
    signal.throwIfAborted();
    const saved = { ...latest, videoLocalPath: relativePath, updatedAt: Date.now() };
    try {
      await opts.repository.upsertJob(saved);
    } catch (err) {
      // StudioRepository updates its map before flushing. Restore that entry on a
      // failed flush, but never roll back a newer update from another operation.
      if ((await opts.repository.getJob(job.requestId)) === saved) {
        await opts.repository.upsertJob(latest).catch(() => {});
      }
      throw err;
    }
    return { status: 'downloaded' as const, relativePath };
  } catch (err) {
    if (published) await unlink(published);
    throw err;
  } finally {
    if (response.body && !response.body.locked) void response.body.cancel().catch(() => {});
    if (staged) await unlink(temp);
  }
}

export async function downloadFinishedVideos(opts: DownloadOptions): Promise<DownloadReport> {
  const report: DownloadReport = { downloaded: 0, skipped: 0, failed: 0, items: [] };
  for (const job of opts.jobs) {
    const id = { requestId: job.requestId, shotId: job.shotId };
    if (job.status !== 'succeeded' || typeof job.videoUrl !== 'string' || !job.videoUrl.trim()) {
      report.items.push({ ...id, status: 'skipped' });
      report.skipped++;
      continue;
    }
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    try {
      const result = await downloadOne(opts, { ...job }, signal);
      report.items.push({ ...id, ...result });
      report[result.status]++;
    } catch (err) {
      const error = opts.signal?.aborted
        ? '下载已取消'
        : timeout.aborted
          ? '视频下载超时'
          : err instanceof DownloadError
            ? err.message
            : '视频下载或本地保存失败，请检查网络、磁盘及目录权限';
      report.items.push({ ...id, status: 'failed', error });
      report.failed++;
    }
  }
  return report;
}
