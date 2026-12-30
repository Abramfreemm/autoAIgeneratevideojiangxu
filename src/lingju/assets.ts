import { readdir, readFile, mkdir, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import type { AssetKind } from '../shared/types.ts';
import { ASSET_KIND_FOLDER_ALIASES } from '../shared/asset-kinds.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { JiangxuError } from '../shared/errors.ts';
import { detectMediaFormat } from '../shared/media-domains.ts';
import type { LingjuClient } from './client.ts';
import type { LingjuUploader } from './uploader.ts';

const IMAGE_EXT_RE = /\.(png|jpe?g|webp)$/i;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const MAX_ASSET_NAME_CHARS = 32;

export interface ScannedAssetFile {
  absolutePath: string;
  relativePath: string;
  kind: AssetKind;
  name: string;
  bytes: number;
  sha256: string;
  mime: string;
  extension: string;
}

export interface AssetFolderScanResult {
  folderPath: string;
  items: ScannedAssetFile[];
  warnings: string[];
}

export interface AssetUploadItemResult extends ScannedAssetFile {
  status: 'planned' | 'uploaded' | 'skipped' | 'failed';
  url?: string;
  taskId?: string;
  verified?: boolean;
  error?: string;
}

export function scanDigest(scan: AssetFolderScanResult, projectId: number): string {
  return sha256Hex([projectId, scan.folderPath, scan.items.map((i) => [i.relativePath, i.kind, i.name, i.sha256])]);
}

export interface AssetUploadReport {
  scanDigest?: string;
  projectId: number;
  folderPath: string;
  dryRun: boolean;
  total: number;
  uploaded: number;
  skipped: number;
  failed: number;
  warnings: string[];
  items: AssetUploadItemResult[];
}

export interface AssetUploadProgress {
  active: boolean;
  phase: 'idle' | 'renaming' | 'uploading' | 'done' | 'error';
  message: string;
  folder?: string;
  folderIndex: number;
  folderCount: number;
  itemIndex: number;
  itemTotal: number;
  uploaded: number;
  skipped: number;
  failed: number;
}

function normalizeSegment(seg: string): string {
  return seg.trim().toLowerCase();
}

function matchKindBySegment(seg: string): AssetKind | undefined {
  const norm = normalizeSegment(seg);
  for (const kind of Object.keys(ASSET_KIND_FOLDER_ALIASES) as AssetKind[]) {
    if (ASSET_KIND_FOLDER_ALIASES[kind].some((alias) => alias.toLowerCase() === norm)) {
      return kind;
    }
  }
  return undefined;
}

function matchKindByFilePrefix(fileStem: string): { kind: AssetKind; rest: string } | undefined {
  const trimmed = fileStem.trim();
  const prefixMap: Array<[string, AssetKind]> = [
    ['人物-', 'character'],
    ['人物_', 'character'],
    ['角色-', 'character'],
    ['角色_', 'character'],
    ['场景-', 'scene'],
    ['场景_', 'scene'],
    ['物品图-', 'item'],
    ['物品图_', 'item'],
    ['道具图-', 'item'],
    ['道具图_', 'item'],
    ['道具-', 'item'],
    ['道具_', 'item'],
    ['物品-', 'item'],
    ['物品_', 'item'],
    ['参考-', 'reference'],
    ['参考_', 'reference'],
    ['参考图-', 'reference'],
    ['参考图_', 'reference']
  ];
  for (const [prefix, kind] of prefixMap) {
    if (trimmed.startsWith(prefix) && trimmed.slice(prefix.length).trim()) {
      return { kind, rest: trimmed.slice(prefix.length).trim() };
    }
  }
  return undefined;
}

export function inferAssetKind(
  relativePath: string,
  defaultKind: AssetKind = 'reference'
): {
  kind: AssetKind;
  stem: string;
} {
  const parts = relativePath.split(/[\\/]/).filter(Boolean);
  const fileName = parts.pop() ?? '';
  const stemRaw = basename(fileName, extname(fileName)).trim();

  for (const seg of parts) {
    const kind = matchKindBySegment(seg);
    if (kind) return { kind, stem: stemRaw };
  }
  const byPrefix = matchKindByFilePrefix(stemRaw);
  if (byPrefix) return { kind: byPrefix.kind, stem: byPrefix.rest };
  return { kind: defaultKind, stem: stemRaw };
}

function truncateAssetName(name: string): { name: string; truncated: boolean } {
  const chars = Array.from(name);
  if (chars.length <= MAX_ASSET_NAME_CHARS) return { name, truncated: false };
  return { name: chars.slice(0, MAX_ASSET_NAME_CHARS).join(''), truncated: true };
}

export async function scanAssetFolder(
  folderPath: string,
  opts: { defaultKind?: AssetKind } = {}
): Promise<AssetFolderScanResult> {
  const folderStat = await stat(folderPath).catch((err) => {
    throw new JiangxuError(
      'INVALID_INPUT',
      `无法读取资产文件夹：${folderPath}（${err instanceof Error ? err.message : String(err)}）`
    );
  });
  if (!folderStat.isDirectory()) {
    throw new JiangxuError('INVALID_INPUT', `指定路径不是文件夹：${folderPath}`);
  }

  const items: ScannedAssetFile[] = [];
  const warnings: string[] = [];

  // If the user selects an asset folder itself (e.g. 物品图 / 角色图), use its
  // folder name as the kind for files directly inside it. Without this, the
  // relative path loses the folder context and everything falls back to the
  // "uncategorized" kind.
  const pathParts = resolve(folderPath)
    .split(/[\\/]+/)
    .filter(Boolean)
    .reverse();
  let rootKind: AssetKind | undefined;
  for (const part of pathParts.slice(0, 2)) {
    rootKind = matchKindBySegment(part);
    if (rootKind) break;
  }
  const fallbackKind: AssetKind = rootKind ?? opts.defaultKind ?? 'reference';

  async function walk(absDir: string): Promise<void> {
    const entries = await readdir(absDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    for (const entry of entries) {
      if (
        entry.name.startsWith('.') ||
        entry.name === '__MACOSX' ||
        entry.name === 'node_modules' ||
        entry.name === '匠序'
      ) {
        continue;
      }
      if (entry.isSymbolicLink()) {
        warnings.push(`跳过符号链接：${entry.name}`);
        continue;
      }
      const absPath = join(absDir, entry.name);
      if (entry.isDirectory()) {
        await walk(absPath);
        continue;
      }
      if (!entry.isFile() || !IMAGE_EXT_RE.test(entry.name)) continue;

      const relPath = relative(folderPath, absPath).split(sep).join('/');
      const bytes = await readFile(absPath);
      if (bytes.length === 0) {
        warnings.push(`跳过空文件：${relPath}`);
        continue;
      }
      if (bytes.length > MAX_IMAGE_BYTES) {
        warnings.push(`跳过超过 25 MiB 的图片：${relPath}`);
        continue;
      }
      let detected;
      try {
        detected = detectMediaFormat(bytes);
      } catch (err) {
        warnings.push(`跳过非有效图片：${relPath}（${err instanceof Error ? err.message : String(err)}）`);
        continue;
      }
      if (detected.category !== 'image') {
        warnings.push(`跳过非图片媒体：${relPath}`);
        continue;
      }

      const { kind, stem } = inferAssetKind(relPath, fallbackKind);
      const rawName = stem || basename(entry.name, extname(entry.name));
      const { name, truncated } = truncateAssetName(rawName);
      if (truncated) {
        warnings.push(`文件名超过 ${MAX_ASSET_NAME_CHARS} 字符已截断：${rawName} → ${name}`);
      }

      items.push({
        absolutePath: absPath,
        relativePath: relPath,
        kind,
        name,
        bytes: bytes.length,
        sha256: sha256Hex(bytes),
        mime: detected.mime,
        extension: detected.extension
      });
    }
  }

  await walk(folderPath);
  items.sort((a, b) => a.relativePath.localeCompare(b.relativePath, 'zh-CN'));
  return { folderPath, items, warnings };
}

/**
 * Creates a sibling asset folder (e.g. 参考图) next to 场景图/角色图/物品图
 * when the selected folder is the project root or one of the known asset folders.
 */
export async function ensureReferenceAssetFolder(
  selectedFolder: string
): Promise<{ folderPath: string; created: boolean }> {
  const resolved = resolve(selectedFolder);
  const base = basename(resolved).trim().toLowerCase();
  const isAssetKindFolder = (Object.keys(ASSET_KIND_FOLDER_ALIASES) as AssetKind[]).some((kind) =>
    ASSET_KIND_FOLDER_ALIASES[kind].some((alias) => alias.toLowerCase() === base)
  );
  const root = isAssetKindFolder ? dirname(resolved) : resolved;
  const target = join(root, '参考图');
  const existed = await stat(target)
    .then((s) => s.isDirectory())
    .catch(() => false);
  await mkdir(target, { recursive: true });
  return { folderPath: target, created: !existed };
}

export interface SingleAssetUploadResult {
  projectId: number;
  kind: AssetKind;
  name: string;
  url: string;
  taskId?: string;
  verified?: boolean;
  warnings: string[];
}

export interface UploadSingleAssetOptions {
  client: LingjuClient;
  uploader: LingjuUploader;
  projectId: number;
  filePath: string;
  kind: AssetKind;
  name?: string;
  verifyListed?: boolean;
  verifyTimeoutMs?: number;
  verifyIntervalMs?: number;
  onProgress?: (message: string) => void;
  signal?: AbortSignal;
}

export async function uploadSingleAssetToLingju(opts: UploadSingleAssetOptions): Promise<SingleAssetUploadResult> {
  const fileStat = await stat(opts.filePath).catch((err) => {
    throw new JiangxuError(
      'INVALID_INPUT',
      `无法读取资产文件：${opts.filePath}（${err instanceof Error ? err.message : String(err)}）`
    );
  });
  if (!fileStat.isFile()) throw new JiangxuError('INVALID_INPUT', `资产路径不是文件：${opts.filePath}`);
  if (!IMAGE_EXT_RE.test(opts.filePath)) {
    throw new JiangxuError('INVALID_INPUT', `仅支持 PNG/JPEG/WebP 图片：${opts.filePath}`);
  }
  if (fileStat.size > MAX_IMAGE_BYTES) {
    throw new JiangxuError('INVALID_INPUT', `图片超过 25MB 上限：${opts.filePath}`);
  }
  const bytes = await readFile(opts.filePath);
  const detected = detectMediaFormat(bytes);
  if (!detected || !detected.mime.startsWith('image/')) {
    throw new JiangxuError('INVALID_INPUT', `文件内容不是有效的 PNG/JPEG/WebP 图片：${opts.filePath}`);
  }

  const rawName = (opts.name?.trim() || basename(opts.filePath, extname(opts.filePath))).trim();
  if (!rawName) throw new JiangxuError('INVALID_INPUT', '资产名称不能为空');
  const { name, truncated } = truncateAssetName(rawName);
  const warnings: string[] = [];
  if (truncated) warnings.push(`资产名称超过 32 字符，已截断为：${name}`);

  opts.signal?.throwIfAborted();
  opts.onProgress?.(`上传补充资产：${name}`);
  const uploadedFile = await retryRateLimited(() => opts.uploader.uploadFile(opts.filePath));
  const res = await retryRateLimited(() =>
    opts.client.submitUploadedAsset(opts.kind, opts.projectId, name, uploadedFile.url)
  );

  let verified: boolean | undefined;
  if (opts.verifyListed !== false) {
    const timeoutMs = opts.verifyTimeoutMs ?? 10_000;
    const intervalMs = opts.verifyIntervalMs ?? 500;
    const deadline = Date.now() + timeoutMs;
    verified = false;
    while (Date.now() < deadline) {
      try {
        const rows = await opts.client.listAssetTasks(opts.kind, opts.projectId);
        const found = rows.some(
          (row) =>
            extractCloudAssetName(row) === name &&
            (extractCloudAssetUrl(row) === uploadedFile.url || !extractCloudAssetUrl(row))
        );
        if (found) {
          verified = true;
          break;
        }
      } catch {
        // Ignore transient list error until deadline.
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    if (!verified) warnings.push(`上传成功但暂未在资产列表核对到：${opts.kind} · ${name}`);
  }

  return {
    projectId: opts.projectId,
    kind: opts.kind,
    name,
    url: uploadedFile.url,
    taskId: res.taskId,
    verified,
    warnings
  };
}

function extractCloudAssetUrl(raw: Record<string, unknown>): string | undefined {
  const url = raw.url ?? raw.image_url ?? raw.img_url ?? raw.imageUrl;
  return typeof url === 'string' ? url : undefined;
}

function extractCloudAssetName(raw: Record<string, unknown>): string {
  return String(raw.name ?? raw.title ?? '').trim();
}

export interface UploadAssetFolderOptions {
  expectedScanDigest?: string;
  client: LingjuClient;
  uploader: LingjuUploader;
  projectId: number;
  folderPath: string;
  defaultKind?: AssetKind;
  skipExisting?: boolean;
  dryRun?: boolean;
  verifyListed?: boolean;
  verifyTimeoutMs?: number;
  verifyIntervalMs?: number;
  onProgress?: (message: string) => void;
  onProgressDetail?: (progress: { index: number; total: number; kind: AssetKind; name: string }) => void;
  /** Optional upload-only names keyed by folder-relative path (local file names stay untouched). */
  nameOverrides?: Record<string, string>;
  signal?: AbortSignal;
}

async function retryRateLimited<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const message = err instanceof Error ? err.message : String(err);
      if (i < attempts - 1 && /请求频繁|稍后重试|rate.?limit|too many requests|429/i.test(message)) {
        await new Promise((resolve) => setTimeout(resolve, 800 * (i + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export async function uploadAssetFolderToLingju(opts: UploadAssetFolderOptions): Promise<AssetUploadReport> {
  const scan = await scanAssetFolder(opts.folderPath, { defaultKind: opts.defaultKind });
  if (opts.expectedScanDigest !== undefined && opts.expectedScanDigest !== scanDigest(scan, opts.projectId)) {
    throw new JiangxuError('REVISION_CONFLICT', '项目、文件或分类已变化，请重新扫描后确认上传');
  }
  const warnings = [...scan.warnings];
  const items: AssetUploadItemResult[] = scan.items.map((item) => {
    const override = opts.nameOverrides?.[item.relativePath];
    return {
      ...item,
      ...(override ? { name: truncateAssetName(override).name } : {}),
      status: 'planned'
    };
  });

  if (opts.dryRun) {
    return {
      projectId: opts.projectId,
      folderPath: scan.folderPath,
      dryRun: true,
      total: items.length,
      uploaded: 0,
      skipped: 0,
      failed: 0,
      warnings,
      items
    };
  }

  // When uncategorized images default to 参考图, keep the local structure
  // aligned with 场景图/角色图/物品图 by creating a sibling 参考图 folder.
  if (opts.defaultKind === 'reference') {
    try {
      const ensured = await ensureReferenceAssetFolder(opts.folderPath);
      if (ensured.created) {
        warnings.push(`已自动创建本地参考图文件夹：${ensured.folderPath}`);
      }
    } catch (err) {
      warnings.push(`自动创建参考图文件夹失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Preload existing assets by kind when skipping duplicates by name
  const existingNamesByKind = new Map<AssetKind, Set<string>>();
  if (opts.skipExisting !== false) {
    const kinds = [...new Set(items.map((i) => i.kind))];
    for (const kind of kinds) {
      try {
        const rows = await opts.client.listAssetTasks(kind, opts.projectId);
        const names = new Set<string>();
        for (const row of rows) {
          const n = extractCloudAssetName(row);
          if (n) names.add(n);
        }
        existingNamesByKind.set(kind, names);
      } catch (err) {
        warnings.push(
          `读取现有 ${kind} 资产列表失败，将不跳过同名项：${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  const uploadedItems: AssetUploadItemResult[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    opts.signal?.throwIfAborted();
    opts.onProgress?.(`上传资产 ${i + 1}/${items.length} · ${item.kind} · ${item.name}`);
    opts.onProgressDetail?.({ index: i + 1, total: items.length, kind: item.kind, name: item.name });

    if (opts.skipExisting !== false && existingNamesByKind.get(item.kind)?.has(item.name)) {
      item.status = 'skipped';
      item.error = '同名资产已存在于目标项目，已跳过';
      skipped++;
      continue;
    }

    try {
      const uploadedFile = await retryRateLimited(() => opts.uploader.uploadFile(item.absolutePath));
      if (uploadedFile.sha256 !== item.sha256) {
        throw new JiangxuError('INVALID_INPUT', `上传过程中文件内容发生变化：${item.relativePath}`);
      }
      const res = await retryRateLimited(() =>
        opts.client.submitUploadedAsset(item.kind, opts.projectId, item.name, uploadedFile.url)
      );
      item.status = 'uploaded';
      item.url = uploadedFile.url;
      item.taskId = res.taskId;
      uploaded++;
      uploadedItems.push(item);
    } catch (err) {
      item.status = 'failed';
      item.error = err instanceof Error ? err.message : String(err);
      failed++;
    }
  }

  // Optional verification that newly uploaded assets appear in the project asset list
  if (opts.verifyListed !== false && uploadedItems.length > 0) {
    const timeoutMs = opts.verifyTimeoutMs ?? 10_000;
    const intervalMs = opts.verifyIntervalMs ?? 500;
    const deadline = Date.now() + timeoutMs;
    const pending = new Map(uploadedItems.map((it) => [`${it.kind}\0${it.name}\0${it.url}`, it]));
    const kinds = [...new Set(uploadedItems.map((it) => it.kind))];

    while (pending.size > 0 && Date.now() < deadline) {
      for (const kind of kinds) {
        const kindPending = [...pending.values()].filter((it) => it.kind === kind);
        if (kindPending.length === 0) continue;
        try {
          const rows = await opts.client.listAssetTasks(kind, opts.projectId);
          for (const it of kindPending) {
            const found = rows.some(
              (row) =>
                extractCloudAssetName(row) === it.name &&
                (extractCloudAssetUrl(row) === it.url || !extractCloudAssetUrl(row))
            );
            if (found) {
              it.verified = true;
              pending.delete(`${it.kind}\0${it.name}\0${it.url}`);
            }
          }
        } catch {
          // Ignore transient poll error until deadline
        }
      }
      if (pending.size > 0) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs));
      }
    }
    for (const it of pending.values()) {
      it.verified = false;
      it.status = 'failed';
      it.error = '平台已受理但未在资产列表中核对到，请刷新项目资产或重试';
      uploaded = Math.max(0, uploaded - 1);
      failed++;
      warnings.push(`上传成功但未在资产列表核对到：${it.kind} · ${it.name}`);
    }
  }

  return {
    projectId: opts.projectId,
    folderPath: scan.folderPath,
    dryRun: false,
    total: items.length,
    uploaded,
    skipped,
    failed,
    warnings,
    items
  };
}
