import { createHash } from 'node:crypto';
import type { LingjuConnectionState, LingjuServerId } from '../shared/types.ts';
import { LINGJU_SERVERS } from '../shared/media-domains.ts';
import { JiangxuError } from '../shared/errors.ts';

/**
 * Minimal structural contract for DSH Credentials service (ctx.credentials).
 * Matches @deepseek-ai/dsh-credentials methods without hard-coupling type imports.
 */
export interface CredentialRecordLike {
  kind: string;
  payload?: Record<string, unknown>;
}

export interface CredentialsServiceLike {
  readRecord(key: string): Promise<CredentialRecordLike | undefined>;
  modifyRecord?(
    key: string,
    fn: (current: CredentialRecordLike | undefined) => Promise<unknown> | unknown
  ): Promise<unknown>;
}

export interface ResolvedLingjuSession {
  connected: boolean;
  server: LingjuServerId;
  baseUrl: string;
  workbenchUrl: string;
  token?: string;
  accountId?: string;
  accountName?: string;
  accountKey?: string;
  message?: string;
}

/**
 * Computes the exact credential record keys used by the installed official
 * dsh-judian-tool-plugin, enabling zero-password reuse of the host's Lingju login.
 */
export function officialLingjuCredentialKeys(baseUrl: string): {
  serverSelection: string;
  grant: string;
} {
  const hashPart = createHash('sha256').update(baseUrl).digest('hex').slice(0, 24);
  const isTest = baseUrl === LINGJU_SERVERS.test.origin;
  return {
    serverSelection: 'dsh-judian-tool-plugin/server-selection',
    grant: isTest ? 'dsh-aigc-platform/lingju' : `dsh-judian-tool-plugin/lingju-${hashPart}`
  };
}

export function resolveServerBaseUrl(server: LingjuServerId): string {
  return LINGJU_SERVERS[server].origin;
}

export class LingjuAuthBridge {
  private readonly credentials?: CredentialsServiceLike;

  constructor(credentials?: CredentialsServiceLike) {
    this.credentials = credentials;
  }

  async resolveActiveServer(): Promise<LingjuServerId> {
    if (!this.credentials) return 'production';
    try {
      const rec = await this.credentials.readRecord('dsh-judian-tool-plugin/server-selection');
      if (rec?.kind === 'grant' && rec.payload && typeof rec.payload === 'object') {
        const payload = rec.payload as Record<string, unknown>;
        if (payload.routing === 'account-prefix-v1' && (payload.server === 'test' || payload.server === 'production')) {
          return payload.server;
        }
      }
    } catch {
      // Fallback to production when selection record is unavailable
    }
    return 'production';
  }

  async resolveSession(preferredServer?: LingjuServerId): Promise<ResolvedLingjuSession> {
    const server = preferredServer ?? (await this.resolveActiveServer());
    const baseUrl = resolveServerBaseUrl(server);
    const workbenchUrl = LINGJU_SERVERS[server].workbenchUrl;
    if (!this.credentials) {
      return {
        connected: false,
        server,
        baseUrl,
        workbenchUrl,
        message: '宿主凭据服务不可用，请确认已启用灵矩账号插件'
      };
    }
    const keys = officialLingjuCredentialKeys(baseUrl);
    let record: CredentialRecordLike | undefined;
    try {
      record = await this.credentials.readRecord(keys.grant);
    } catch (err) {
      return {
        connected: false,
        server,
        baseUrl,
        workbenchUrl,
        message: err instanceof Error ? err.message : '读取宿主观矩凭据失败'
      };
    }
    if (record?.kind !== 'grant' || !record.payload) {
      return { connected: false, server, baseUrl, workbenchUrl, message: '尚未登录灵矩，请在宿主侧栏登录灵矩账号' };
    }
    const payload = record.payload as Record<string, unknown>;
    const token = typeof payload.auth_token === 'string' ? payload.auth_token : '';
    if (!token || payload.status === 'expired') {
      return { connected: false, server, baseUrl, workbenchUrl, message: '灵矩登录已失效，请重新登录灵矩账号' };
    }
    if (payload.baseUrl && String(payload.baseUrl) !== baseUrl) {
      return { connected: false, server, baseUrl, workbenchUrl, message: '凭据与当前服务器不匹配' };
    }
    const accountId = typeof payload.accountId === 'string' ? payload.accountId : undefined;
    const accountName = typeof payload.accountName === 'string' ? payload.accountName : undefined;
    const accountKey = createHash('sha256')
      .update(
        payload.protocol === 'dshagent-v1' ? JSON.stringify([baseUrl, accountName ?? '']) : baseUrl + (accountId ?? '')
      )
      .digest('hex')
      .slice(0, 16);

    return {
      connected: true,
      server,
      baseUrl,
      workbenchUrl,
      token,
      accountId,
      accountName,
      accountKey
    };
  }

  async connectionState(preferredServer?: LingjuServerId): Promise<LingjuConnectionState> {
    const s = await this.resolveSession(preferredServer);
    return {
      status: s.connected ? 'connected' : 'login_required',
      server: s.server,
      baseUrl: s.baseUrl,
      workbenchUrl: s.workbenchUrl,
      accountId: s.accountId,
      accountName: s.accountName,
      accountKey: s.accountKey,
      points: null,
      message: s.connected ? undefined : s.message
    };
  }

  async assertSession(): Promise<
    ResolvedLingjuSession & { token: string; accountKey: string; accountName: string; accountId: string }
  > {
    const s = await this.resolveSession();
    if (!s.connected || !s.token) {
      throw new JiangxuError('LOGIN_REQUIRED', s.message || '请先登录灵矩账号');
    }
    return {
      connected: true,
      server: s.server,
      baseUrl: s.baseUrl,
      workbenchUrl: s.workbenchUrl,
      token: s.token,
      accountKey: s.accountKey ?? 'unknown',
      accountName: s.accountName ?? s.accountId ?? 'lingju-user',
      accountId: s.accountId ?? 'unknown'
    };
  }
}
