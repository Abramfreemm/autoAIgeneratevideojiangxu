import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { LingjuClient } from './client.ts';
import { detectMediaFormat, normalizeQiniuUploadEndpoint } from '../shared/media-domains.ts';
import { JiangxuError } from '../shared/errors.ts';

export interface UploadedMaterial {
  url: string;
  key: string;
  sha256: string;
  bytes: number;
  mime: string;
}

interface ParsedUploadToken {
  accessKey: string;
  bucket: string;
  scopeKey: string;
  deadline: number;
  isPrefixalScope: boolean;
  insertOnly: boolean;
}

function parseUploadToken(token: string): ParsedUploadToken | null {
  const parts = token.split(':');
  if (parts.length !== 3 || !parts.every((p) => /^[A-Za-z0-9_=-]+$/.test(p))) return null;
  const [accessKey, _sign, encodedPolicy] = parts;
  try {
    const policyRaw = Buffer.from(encodedPolicy!, 'base64url').toString('utf8');
    const policy = JSON.parse(policyRaw) as Record<string, unknown>;
    if (typeof policy.scope !== 'string' || !Number.isSafeInteger(policy.deadline)) return null;
    const [bucket, ...rest] = policy.scope.split(':');
    if (!bucket || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(bucket) || rest.length > 1) return null;
    return {
      accessKey: accessKey!,
      bucket,
      scopeKey: rest.join(':'),
      deadline: Number(policy.deadline),
      isPrefixalScope: policy.isPrefixalScope === 1,
      insertOnly: policy.insertOnly === 1
    };
  } catch {
    return null;
  }
}

export class LingjuUploader {
  private readonly client: LingjuClient;
  private readonly fetchImpl: typeof fetch;
  private readonly extraAllowedHosts: readonly string[];
  private readonly cache = new Map<string, UploadedMaterial>();

  constructor(client: LingjuClient, fetchImpl: typeof fetch = fetch, extraAllowedHosts: string[] = []) {
    this.client = client;
    this.fetchImpl = fetchImpl;
    this.extraAllowedHosts = extraAllowedHosts;
  }

  private async resolveUploadEndpoint(
    configuredHost: string | undefined,
    parsedToken: ParsedUploadToken,
    signal: AbortSignal
  ): Promise<string> {
    if (configuredHost) {
      const endpoint = normalizeQiniuUploadEndpoint(configuredHost, this.extraAllowedHosts);
      if (!endpoint) {
        throw new JiangxuError('PLATFORM_API_ERROR', `灵矩返回的七牛上传地址无效：${configuredHost}`);
      }
      return endpoint;
    }

    // Follow the official plugin: query Qiniu region API for the bucket's upload domain.
    const query = new URL('https://uc.qiniuapi.com/v4/query');
    query.searchParams.set('ak', parsedToken.accessKey);
    query.searchParams.set('bucket', parsedToken.bucket);
    let regions: Record<string, unknown> | null = null;
    try {
      const response = await this.fetchImpl(query, {
        method: 'GET',
        redirect: 'error',
        signal
      });
      if (response.ok) {
        regions = (await response.json()) as Record<string, unknown>;
      }
    } catch {
      regions = null;
    }
    const hosts = Array.isArray(regions?.hosts) ? (regions!.hosts as Array<Record<string, unknown>>) : [];
    const up = (hosts[0]?.up ?? {}) as Record<string, unknown>;
    const domains = Array.isArray(up.domains) ? (up.domains as unknown[]) : [];
    const firstDomain = domains.find((d): d is string => typeof d === 'string' && d.trim().length > 0);
    const endpoint = firstDomain ? normalizeQiniuUploadEndpoint(firstDomain, this.extraAllowedHosts) : null;
    if (!endpoint) {
      throw new JiangxuError(
        'PLATFORM_API_ERROR',
        '无法查询七牛上传区域，请检查网络连接或联系灵矩平台确认上传域名配置'
      );
    }
    return endpoint;
  }

  async uploadFile(filePath: string): Promise<UploadedMaterial> {
    const bytes = await readFile(filePath);
    if (bytes.length === 0) {
      throw new JiangxuError('INVALID_INPUT', `图片为空：${filePath}`);
    }
    if (bytes.length > 256 * 1024 * 1024) {
      throw new JiangxuError('INVALID_INPUT', `图片超过 256 MiB 上限：${filePath}`);
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const cached = this.cache.get(sha256);
    if (cached) return cached;

    const format = detectMediaFormat(bytes);
    if (format.category !== 'image') {
      throw new JiangxuError('INVALID_INPUT', `参考图必须为 PNG/JPEG/WebP，当前为 ${format.mime}`);
    }
    const tokenCfg = await this.client.getUploadToken();
    if (!tokenCfg.token || !tokenCfg.keyPrefix || !tokenCfg.qiniuUrl) {
      throw new JiangxuError('PLATFORM_API_ERROR', '灵矩未返回有效七牛上传凭证');
    }
    if (!/^[A-Za-z0-9/_-]+\/$/.test(tokenCfg.keyPrefix)) {
      throw new JiangxuError('PLATFORM_API_ERROR', '七牛上传前缀格式异常');
    }
    const base = new URL(tokenCfg.qiniuUrl);
    if (base.protocol !== 'https:') {
      throw new JiangxuError('PLATFORM_API_ERROR', '七牛下载域名必须为 HTTPS');
    }

    const parsedToken = parseUploadToken(tokenCfg.token);
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsedToken) {
      if (parsedToken.deadline - nowSec <= 30) {
        throw new JiangxuError('PLATFORM_API_ERROR', '七牛上传凭证已过期或即将过期，请重试获取');
      }
    }

    const key = `${tokenCfg.keyPrefix}images/${randomUUID().replaceAll('-', '')}${format.extension}`;
    if (parsedToken && parsedToken.scopeKey) {
      const inScope = parsedToken.isPrefixalScope
        ? key.startsWith(parsedToken.scopeKey)
        : key === parsedToken.scopeKey;
      if (!inScope && !parsedToken.insertOnly) {
        throw new JiangxuError('PLATFORM_API_ERROR', '上传对象键不在七牛凭证允许的范围内');
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000);
    try {
      const uploadEndpoint = await this.resolveUploadEndpoint(
        tokenCfg.uploadUrl,
        parsedToken ?? {
          accessKey: '',
          bucket: '',
          scopeKey: '',
          deadline: Number.MAX_SAFE_INTEGER,
          isPrefixalScope: false,
          insertOnly: false
        },
        controller.signal
      );

      const form = new FormData();
      form.append('token', tokenCfg.token);
      form.append('key', key);
      form.append('file', new Blob([new Uint8Array(bytes)], { type: format.mime }), basename(filePath));

      let response: Response;
      try {
        response = await this.fetchImpl(uploadEndpoint, {
          method: 'POST',
          body: form,
          redirect: 'error',
          signal: controller.signal
        });
      } catch (err) {
        throw new JiangxuError('PLATFORM_TRANSPORT_ERROR', '七牛上传请求失败', undefined, err);
      }
      if (!response.ok) {
        throw new JiangxuError('PLATFORM_API_ERROR', `七牛上传失败（HTTP ${response.status}）`);
      }
      const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || body.key !== key || typeof body.hash !== 'string' || !body.hash) {
        throw new JiangxuError('PLATFORM_API_ERROR', '七牛未确认上传对象名与哈希，请核对上传结果');
      }
      const finalUrl = new URL(key, base).href;
      const result: UploadedMaterial = {
        url: finalUrl,
        key,
        sha256,
        bytes: bytes.length,
        mime: format.mime
      };
      this.cache.set(sha256, result);
      return result;
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
