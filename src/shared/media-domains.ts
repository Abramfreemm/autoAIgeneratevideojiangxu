import { JiangxuError } from './errors.ts';

/**
 * Trusted Lingju AI platform & media CDN hosts observed on production and staging environments.
 * Supports multi-CDN origins (qcdn-ai.lingjudongman.com, qcdn.818watch.com, qsmcdn.919watch.com, qcdn-test.judianwangluo.com).
 */
export const TRUSTED_MEDIA_HOSTS: ReadonlySet<string> = new Set([
  'qcdn-ai.lingjudongman.com',
  'qcdn.818watch.com',
  'qsmcdn.919watch.com',
  'qcdn-test.judianwangluo.com'
]);

export const TRUSTED_UPLOAD_SUFFIXES = ['qiniup.com', 'qiniuapi.com', 'qbox.me'] as const;

export const LINGJU_SERVERS = Object.freeze({
  production: {
    id: 'production' as const,
    name: '正式服',
    origin: 'https://judian.lingjudongman.com',
    workbenchUrl: 'https://judian.lingjudongman.com/spa/home'
  },
  test: {
    id: 'test' as const,
    name: '测试服',
    origin: 'https://ai-video-test.judianwangluo.com',
    workbenchUrl: 'https://ai-video-test.judianwangluo.com/spa/home'
  }
});

export function isTrustedMediaUrl(
  rawUrl: string,
  extraAllowedHosts: readonly string[] = []
): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return extraAllowedHosts.includes(parsed.hostname);
    }
    if (parsed.protocol !== 'https:') return false;
    if (TRUSTED_MEDIA_HOSTS.has(parsed.hostname)) return true;
    if (parsed.hostname.endsWith('.lingjudongman.com')) return true;
    return extraAllowedHosts.includes(parsed.hostname);
  } catch {
    return false;
  }
}

export function assertTrustedMediaUrl(rawUrl: string, extraAllowedHosts: readonly string[] = []): URL {
  if (!isTrustedMediaUrl(rawUrl, extraAllowedHosts)) {
    throw new JiangxuError(
      'MEDIA_UNTRUSTED_DOMAIN',
      `媒体地址不在灵矩受信任域名白名单内：${rawUrl}`
    );
  }
  return new URL(rawUrl);
}

export function isTrustedUploadUrl(rawUrl: string, extraAllowedHosts: string[] = []): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.username || parsed.password) return false;
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return extraAllowedHosts.includes(parsed.hostname);
    }
    if (parsed.protocol !== 'https:') return false;
    return (
      TRUSTED_UPLOAD_SUFFIXES.some(
        (suffix) => parsed.hostname === suffix || parsed.hostname.endsWith('.' + suffix)
      ) || extraAllowedHosts.includes(parsed.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Normalizes a Qiniu upload endpoint (accepts host without scheme, e.g. "upload.qiniup.com")
 * following the official plugin rules: HTTPS only, origin path '/', no credentials/query/port.
 */
export function normalizeQiniuUploadEndpoint(
  raw: string,
  extraAllowedHosts: readonly string[] = []
): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const value = raw.trim();
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    if (url.username || url.password || url.port || url.search || url.hash) return null;
    if (url.pathname !== '/') return null;
    const allowedHost =
      TRUSTED_UPLOAD_SUFFIXES.some(
        (suffix) => url.hostname === suffix || url.hostname.endsWith('.' + suffix)
      ) || extraAllowedHosts.includes(url.hostname);
    if (!allowedHost) return null;
    if (url.protocol !== 'https:') {
      if (url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost') && extraAllowedHosts.includes(url.hostname)) {
        return url.href;
      }
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

export interface DetectedMediaFormat {
  extension: string;
  mime: string;
  category: 'image' | 'video' | 'audio';
}

export function detectMediaFormat(buffer: Buffer): DetectedMediaFormat {
  if (buffer.length < 12) {
    throw new JiangxuError('INVALID_INPUT', '媒体文件头部不完整，无法识别格式');
  }
  // PNG
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { extension: '.png', mime: 'image/png', category: 'image' };
  }
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: '.jpg', mime: 'image/jpeg', category: 'image' };
  }
  const ascii = (start: number, end: number) => buffer.subarray(start, end).toString('ascii');
  // WEBP
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    return { extension: '.webp', mime: 'image/webp', category: 'image' };
  }
  // MP4 / MOV / M4A
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'M4A ' || brand === 'M4B ') {
      return { extension: '.m4a', mime: 'audio/mp4', category: 'audio' };
    }
    if (brand === 'qt  ') {
      return { extension: '.mov', mime: 'video/quicktime', category: 'video' };
    }
    return { extension: '.mp4', mime: 'video/mp4', category: 'video' };
  }
  // WEBM
  if (buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return { extension: '.webm', mime: 'video/webm', category: 'video' };
  }
  // WAV
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') {
    return { extension: '.wav', mime: 'audio/wav', category: 'audio' };
  }
  // MP3
  if (ascii(0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1]! & 0xe0) === 0xe0)) {
    return { extension: '.mp3', mime: 'audio/mpeg', category: 'audio' };
  }
  throw new JiangxuError('INVALID_INPUT', '不支持的媒体文件签名；已拒绝 HTML 或损坏文件');
}
