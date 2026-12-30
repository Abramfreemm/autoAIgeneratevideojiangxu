import type { CatalogAsset, LingjuProjectSummary, LingjuSnippet, VideoModelSpec } from '../shared/types.ts';
import { JiangxuError, redactSecrets } from '../shared/errors.ts';
import { LINGJU_SERVERS } from '../shared/media-domains.ts';
import { normalizeCloudAsset, type RawCloudAssetRecord } from '../core/asset-matcher.ts';
import { normalizeVideoModelsCatalog } from '../core/model-resolver.ts';
import { ASSET_UPLOAD_META } from '../shared/asset-kinds.ts';

export const PLATFORM_SOURCE_HEADER = { 'X-Platform-Source': 'dsh-agent' } as const;

export interface LingjuClientOptions {
  baseUrl: string;
  token?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  extraAllowedMediaHosts?: readonly string[];
}

export interface LingjuProjectListResponse {
  items: LingjuProjectSummary[];
  total: number;
}

export interface LingjuAssetConfigItem {
  id: number;
  projectId: number;
  name: string;
  status: number;
  url?: string;
  created_at?: string;
}

export function isManualProject(project: Record<string, unknown>): boolean {
  return Number(project.workflow ?? 1) === 1;
}

export function workbenchOriginFor(baseUrl: string): string {
  if (baseUrl === LINGJU_SERVERS.test.origin) return LINGJU_SERVERS.test.workbenchUrl;
  return LINGJU_SERVERS.production.workbenchUrl;
}

function asObject(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function dataOf(body: unknown): unknown {
  const obj = asObject(body);
  return obj.data !== undefined ? obj.data : body;
}

function normalizeCollection(body: unknown): { items: Record<string, unknown>[]; total: number } {
  const value = asObject(dataOf(body));
  if (Array.isArray(value)) {
    return { items: value.filter((x) => x && typeof x === 'object') as Record<string, unknown>[], total: value.length };
  }
  const list = value.list ?? value.records ?? value.items ?? value.rows ?? [];
  const items = Array.isArray(list)
    ? (list.filter((x) => x && typeof x === 'object') as Record<string, unknown>[])
    : [];
  return {
    items,
    total: Number.isFinite(Number(value.total ?? value.count)) ? Number(value.total ?? value.count) : items.length
  };
}

function toSnakeCase(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toSnakeCase);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`),
        toSnakeCase(v)
      ])
    );
  }
  return value;
}

export class LingjuClient {
  readonly baseUrl: string;
  readonly token?: string;
  readonly extraAllowedMediaHosts: readonly string[];
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly signal?: AbortSignal;

  constructor(opts: LingjuClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, '');
    this.token = opts.token;
    this.signal = opts.signal;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.extraAllowedMediaHosts = opts.extraAllowedMediaHosts ?? [];
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    opts: { query?: Record<string, unknown>; body?: unknown } = {}
  ): Promise<T> {
    const url = new URL(path, this.baseUrl);
    if (opts.query) {
      for (const [k, v] of Object.entries(opts.query)) {
        if (v === undefined || v === null) continue;
        const snakeKey = k.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
        if (Array.isArray(v)) {
          for (const item of v) url.searchParams.append(`${snakeKey}[]`, String(item));
        } else {
          url.searchParams.append(snakeKey, String(v));
        }
      }
    }
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...PLATFORM_SOURCE_HEADER
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (method === 'POST') headers['Content-Type'] = 'application/json';

    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const signal = this.signal ? AbortSignal.any([this.signal, timeoutSignal]) : timeoutSignal;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(toSnakeCase(opts.body ?? {})) : undefined,
        redirect: 'manual',
        signal
      });
    } catch (err) {
      throw new JiangxuError('PLATFORM_TRANSPORT_ERROR', '灵矩接口网络请求失败或超时', { path, method }, err);
    }
    if (response.status >= 300 && response.status < 400) {
      throw new JiangxuError('PLATFORM_TRANSPORT_ERROR', '灵矩接口返回重定向，已拒绝跟随', {
        path,
        status: response.status
      });
    }
    if (response.status === 401) {
      throw new JiangxuError('LOGIN_REQUIRED', '灵矩登录已失效，请重新登录', { path, status: 401 });
    }
    let rawText: string;
    try {
      rawText = await response.text();
    } catch (err) {
      throw new JiangxuError('PLATFORM_TRANSPORT_ERROR', '读取灵矩响应失败', { path }, err);
    }
    if (rawText.length > 2_000_000) {
      throw new JiangxuError('PLATFORM_API_ERROR', '灵矩响应体超出安全上限', { path });
    }
    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      throw new JiangxuError('PLATFORM_TRANSPORT_ERROR', '灵矩返回非 JSON 响应', { path });
    }
    const obj = asObject(body);
    const code = obj.code;
    if (!response.ok || (code !== undefined && ![0, 200, '0', '200'].includes(code as never))) {
      const msg =
        typeof obj.message === 'string'
          ? redactSecrets(obj.message, this.token).slice(0, 300)
          : `灵矩接口请求失败（HTTP ${response.status}）`;
      throw new JiangxuError('PLATFORM_API_ERROR', msg, { path, httpStatus: response.status, code });
    }
    return dataOf(body) as T;
  }

  async userInfo(): Promise<{ id: number; points: number | null; nickname?: string }> {
    let info: Record<string, unknown>;
    if (this.token && this.baseUrl === LINGJU_SERVERS.production.origin) {
      try {
        info = asObject(await this.request<unknown>('GET', '/dshagent/user/info'));
      } catch {
        info = asObject(await this.request<unknown>('GET', '/api/user/info'));
      }
    } else {
      info = asObject(await this.request<unknown>('GET', '/api/user/info'));
    }
    const id = Number(info.user_id ?? info.id ?? 0);
    const points = Number.isSafeInteger(info.points) ? (info.points as number) : null;
    return {
      id,
      points,
      nickname: typeof info.nickname === 'string' ? info.nickname : undefined
    };
  }

  async listProjects(
    query: { page?: number; perPage?: number; name?: string } = {}
  ): Promise<LingjuProjectListResponse> {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? 100;
    const response = await this.request<unknown>('GET', '/api/project/list', {
      query: { page, per_page: perPage, workflow: 1, name: query.name ?? '' }
    });
    const collection = normalizeCollection(response);
    const items = collection.items.filter(isManualProject).map((p): LingjuProjectSummary => {
      const stat = asObject(p.project_stat);
      const id = Number(p.id);
      return {
        id,
        name: String(p.name ?? p.title ?? ''),
        workflow: 1,
        type: Number(p.type ?? 1),
        styleType: Number(p.style_type ?? 2),
        coverUrl: typeof p.cover_url === 'string' ? p.cover_url : undefined,
        imgCount: Number.isFinite(Number(stat.img_num)) ? Number(stat.img_num) : undefined,
        videoCount: Number.isFinite(Number(stat.video_num)) ? Number(stat.video_num) : undefined,
        updatedAt: typeof p.updated_at === 'string' ? p.updated_at : undefined,
        workbenchUrl: workbenchOriginFor(this.baseUrl)
      };
    });
    return { items, total: collection.total };
  }

  async listAllManualProjects(name = ''): Promise<LingjuProjectSummary[]> {
    const out: LingjuProjectSummary[] = [];
    for (let page = 1; page <= 50; page++) {
      const batch = await this.listProjects({ page, perPage: 100, name });
      out.push(...batch.items);
      if (batch.items.length < 100 || out.length >= batch.total) break;
    }
    return out;
  }

  async listSnippets(projectId: number): Promise<LingjuSnippet[]> {
    const out: LingjuSnippet[] = [];
    for (let page = 1; page <= 50; page++) {
      const resp = await this.request<unknown>('GET', '/api/snippet/list', {
        query: { project_id: projectId, page, per_page: 100 }
      });
      const col = normalizeCollection(resp);
      for (const s of col.items) {
        out.push({
          id: Number(s.id),
          projectId: Number(s.project_id ?? projectId),
          name: String(s.name ?? ''),
          remark: String(s.remark ?? ''),
          status: Number(s.status ?? 1)
        });
      }
      if (col.items.length < 100 || out.length >= col.total) break;
    }
    return out;
  }

  async createSnippet(projectId: number, name: string, remark = ''): Promise<LingjuSnippet> {
    const data = asObject(
      await this.request<unknown>('POST', '/api/snippet/add', {
        body: { project_id: projectId, name, status: 1, remark }
      })
    );
    const directId = Number(data.id ?? data.snippet_id ?? data.snippetId);
    if (Number.isFinite(directId) && directId > 0) {
      return {
        id: directId,
        projectId,
        name: String(data.name ?? name),
        remark: String(data.remark ?? remark),
        status: Number(data.status ?? 1)
      };
    }
    // /api/snippet/add often returns an empty/boolean payload without the new
    // snippet id (the official engine re-lists snippets after creating). Resolve
    // the created snippet by its unique remark marker, falling back to name.
    const rows = await this.listSnippets(projectId);
    const byRemark = remark ? rows.filter((s) => s.remark === remark) : [];
    const matches = byRemark.length > 0 ? byRemark : rows.filter((s) => s.name === name);
    if (matches.length === 1) return matches[0]!;
    return {
      id: directId,
      projectId,
      name: String(data.name ?? name),
      remark: String(data.remark ?? remark),
      status: 1
    };
  }

  async updateSnippet(projectId: number, id: number, changes: { name?: string; remark?: string }): Promise<void> {
    const body: Record<string, unknown> = { project_id: projectId, id };
    if (changes.name !== undefined) body.name = changes.name;
    if (changes.remark !== undefined) body.remark = changes.remark;
    await this.request<unknown>('POST', '/api/snippet/update', { body });
  }

  async getGenerationConfig(scene = 1): Promise<unknown> {
    return this.request<unknown>('GET', '/api/common/scene/generateConfig', { query: { scene } });
  }

  async listVideoModels(): Promise<VideoModelSpec[]> {
    const config = await this.getGenerationConfig(1);
    return normalizeVideoModelsCatalog(config, 6);
  }

  async listProjectAssets(projectId: number): Promise<{ items: CatalogAsset[]; notes: string[] }> {
    const kinds: Array<{ param: string; kind: 'character' | 'scene' | 'item' | 'reference'; label: string }> = [
      { param: 'character', kind: 'character', label: '人物' },
      { param: 'scene', kind: 'scene', label: '场景' },
      { param: 'item', kind: 'item', label: '物品' },
      { param: 'reference-img', kind: 'reference', label: '参考图' }
    ];
    const items: CatalogAsset[] = [];
    const notes: string[] = [];

    for (const { param, kind, label } of kinds) {
      try {
        const seen = new Map<string, CatalogAsset>();
        let totalSeenRows = 0;
        for (let page = 1; page <= 50; page++) {
          const resp = await this.request<unknown>('GET', `/api/${param}/list`, {
            query: { project_id: projectId, page, per_page: 100 }
          });
          const col = normalizeCollection(resp);
          totalSeenRows += col.items.length;
          for (const raw of col.items) {
            const normalized = normalizeCloudAsset(
              kind,
              raw as RawCloudAssetRecord,
              projectId,
              this.extraAllowedMediaHosts
            );
            if (normalized) seen.set(normalized.id, normalized);
          }
          if (col.items.length < 100 || page * 100 >= col.total) break;
        }
        if (totalSeenRows > seen.size) {
          notes.push(`${label}图跳过不可用或重复记录 ${totalSeenRows - seen.size}`);
        }
        items.push(...seen.values());
      } catch (err) {
        if (kind !== 'reference') {
          throw err;
        }
        notes.push(`参考图目录未读全：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { items, notes };
  }

  async listAssetTasks(
    kind: CatalogAsset['kind'],
    projectId: number,
    query: { page?: number; perPage?: number; name?: string } = {}
  ): Promise<Array<Record<string, unknown>>> {
    const meta = ASSET_UPLOAD_META[kind];
    const out: Array<Record<string, unknown>> = [];
    for (let page = query.page ?? 1; page <= 50; page++) {
      const resp = await this.request<unknown>('GET', `/api/${meta.endpoint}/list`, {
        query: {
          project_id: projectId,
          page,
          per_page: query.perPage ?? 100,
          name: query.name ?? ''
        }
      });
      const col = normalizeCollection(resp);
      out.push(...col.items);
      if (col.items.length < 100 || page * 100 >= col.total) break;
    }
    return out;
  }

  async submitUploadedAsset(
    kind: CatalogAsset['kind'],
    projectId: number,
    name: string,
    imgUrl: string
  ): Promise<{ taskId?: string; raw: Record<string, unknown> }> {
    const meta = ASSET_UPLOAD_META[kind];
    const data = asObject(
      await this.request<unknown>('POST', `/api/${meta.endpoint}/submitTask`, {
        body: {
          project_id: projectId,
          name,
          img_url: imgUrl,
          scene: meta.scene,
          source: meta.source,
          generate_method: 2
        }
      })
    );
    const taskId = data.task_id ?? data.id ?? data.taskId;
    return {
      taskId: taskId !== undefined ? String(taskId) : undefined,
      raw: data
    };
  }

  async deleteAssetTasks(projectId: number, ids: Array<string | number>): Promise<number> {
    const unique = [...new Set(ids.map((id) => Number(id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    for (let index = 0; index < unique.length; index += 30) {
      await this.request<unknown>('POST', '/api/task/batchDelete', {
        body: { project_id: projectId, ids: unique.slice(index, index + 30) }
      });
    }
    return unique.length;
  }

  async getUploadToken(): Promise<{
    token: string;
    keyPrefix: string;
    qiniuUrl: string;
    uploadUrl?: string;
  }> {
    const data = asObject(await this.request<unknown>('GET', '/api/common/getQiniuToken'));
    const uploadHostRaw = data.upload_url ?? data.upload_host ?? data.uphost ?? '';
    const uploadHostList = Array.isArray(uploadHostRaw) ? uploadHostRaw : [uploadHostRaw];
    const uploadHost = uploadHostList.find((v) => typeof v === 'string' && v.trim()) ?? '';
    return {
      token: String(data.token ?? ''),
      keyPrefix: String(data.key ?? ''),
      qiniuUrl: String(data.qiniu_url ?? ''),
      uploadUrl: typeof uploadHost === 'string' && uploadHost.trim() ? uploadHost.trim() : undefined
    };
  }

  async getAssetBindStatus(
    mediaType: 'image' | 'video',
    projectId: number,
    bindType: 1 | 2,
    mediaUrl: string
  ): Promise<{ id?: string; status?: string; raw: Record<string, unknown> }> {
    const query = {
      project_id: projectId,
      bind_type: bindType,
      [mediaType === 'image' ? 'image_url' : 'video_url']: mediaUrl
    };
    const detail = asObject(await this.request<unknown>('GET', `/api/${mediaType}AssetBind/detail`, { query }));
    return {
      id: detail.id !== undefined ? String(detail.id) : undefined,
      status: typeof detail.status === 'string' ? detail.status : undefined,
      raw: detail
    };
  }

  async updateAssetBind(
    mediaType: 'image' | 'video',
    projectId: number,
    bindType: 1 | 2,
    mediaUrl: string
  ): Promise<Record<string, unknown>> {
    const body = {
      project_id: projectId,
      bind_type: bindType,
      [mediaType === 'image' ? 'image_url' : 'video_url']: mediaUrl
    };
    return asObject(await this.request<unknown>('POST', `/api/${mediaType}AssetBind/update`, { body }));
  }

  async estimateBatchCalculate(items: Record<string, unknown>[]): Promise<{
    costPoints: number[];
    scopeCostPoints: Array<[number, number]>;
    canSubmit: boolean;
    currentPoints: number | null;
    raw: Record<string, unknown>;
  }> {
    const data = asObject(await this.request<unknown>('POST', '/api/common/points/batchCalculate', { body: items }));
    const points = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN);
    const costs = Array.isArray(data.cost_points) ? data.cost_points.map(points) : [];
    const scopes = Array.isArray(data.scope_cost_points)
      ? data.scope_cost_points.map((s): [number, number] =>
          Array.isArray(s) && s.length === 2 ? [points(s[0]), points(s[1])] : [NaN, NaN]
        )
      : [];
    const canSubmitRaw = data.can_submit;
    const canSubmit = canSubmitRaw === true || canSubmitRaw === 1 || canSubmitRaw === '1';
    const currentPoints = Number.isSafeInteger(data.current_points) ? Number(data.current_points) : null;
    return {
      costPoints: costs,
      scopeCostPoints: scopes,
      canSubmit,
      currentPoints,
      raw: data
    };
  }

  async submitVideoTask(payload: Record<string, unknown>): Promise<{ taskId: string; raw: Record<string, unknown> }> {
    const data = asObject(await this.request<unknown>('POST', '/api/clip/submitTask', { body: payload }));
    const taskId = data.task_id ?? data.id ?? data.taskId;
    return {
      taskId: taskId !== undefined ? String(taskId) : '',
      raw: data
    };
  }

  async listClipVideos(
    projectId: number,
    snippetId: number,
    query: { name?: string; page?: number; perPage?: number } = {}
  ): Promise<{
    items: Array<{
      id: string;
      name: string;
      status: number;
      url?: string;
      modelCode?: string;
      createdAt?: string;
    }>;
    total: number;
  }> {
    const perPage = query.perPage ?? 100;
    const items: Array<{
      id: string;
      name: string;
      status: number;
      url?: string;
      modelCode?: string;
      createdAt?: string;
    }> = [];
    let total = 0;
    for (let page = query.page ?? 1; page <= 50; page++) {
      const resp = await this.request<unknown>('GET', '/api/clip/list', {
        query: {
          project_id: projectId,
          snippet_id: snippetId,
          type: 1,
          page,
          per_page: perPage,
          name: query.name ?? ''
        }
      });
      const col = normalizeCollection(resp);
      total = col.total;
      for (const r of col.items) {
        items.push({
          id: String(r.id ?? r.task_id ?? ''),
          name: String(r.name ?? ''),
          status: Number(r.status ?? 0),
          url: typeof r.url === 'string' ? r.url : undefined,
          modelCode: typeof r.model_code === 'string' ? r.model_code : undefined,
          createdAt: typeof r.created_at === 'string' ? r.created_at : undefined
        });
      }
      if (col.items.length < perPage || items.length >= total) break;
    }
    return { total, items };
  }

  async getTaskErrorInfo(
    projectId: number,
    taskId: string
  ): Promise<{ errorMessage: string; raw: Record<string, unknown> }> {
    const data = asObject(
      await this.request<unknown>('GET', '/api/task/errorInfo', {
        query: { project_id: projectId, id: taskId }
      })
    );
    const errorMessage =
      typeof data.error_message === 'string'
        ? data.error_message
        : typeof data.message === 'string'
          ? data.message
          : typeof data.error === 'string'
            ? data.error
            : '';
    return { errorMessage, raw: data };
  }

  async getTaskDetail(
    projectId: number,
    taskId: string
  ): Promise<{
    id: string;
    projectId?: number;
    name: string;
    status: 'pending' | 'processing' | 'succeeded' | 'failed' | 'unknown';
    url?: string;
    failureReason?: string;
    raw: Record<string, unknown>;
  }> {
    const detail = asObject(
      await this.request<unknown>('GET', '/api/task/detail', {
        query: { project_id: projectId, id: taskId }
      })
    );
    const rawStatus = String(detail.status ?? detail.task_status ?? '').toLowerCase();
    const statusMap: Record<string, 'pending' | 'processing' | 'succeeded' | 'failed' | 'unknown'> = {
      '0': 'pending',
      '1': 'succeeded',
      '2': 'processing',
      '3': 'failed',
      pending: 'pending',
      queued: 'pending',
      waiting: 'pending',
      processing: 'processing',
      running: 'processing',
      generating: 'processing',
      success: 'succeeded',
      succeeded: 'succeeded',
      completed: 'succeeded',
      complete: 'succeeded',
      fail: 'failed',
      failed: 'failed',
      error: 'failed'
    };
    let url =
      typeof detail.url === 'string'
        ? detail.url
        : typeof detail.video_url === 'string'
          ? detail.video_url
          : asObject(detail.result).url;
    if (!url && statusMap[rawStatus] === 'succeeded') {
      const snippetId = Number(asObject(detail.post_params).snippet_id ?? detail.snippet_id ?? 0);
      if (snippetId > 0) {
        const clips = await this.listClipVideos(projectId, snippetId, { name: String(detail.name ?? '') });
        const hit = clips.items.find((x) => x.id === taskId);
        if (hit?.url) url = hit.url;
      }
    }
    return {
      id: String(detail.id ?? taskId),
      projectId: Number.isFinite(Number(detail.project_id)) ? Number(detail.project_id) : undefined,
      name: String(detail.name ?? ''),
      status: statusMap[rawStatus] ?? 'unknown',
      url: typeof url === 'string' ? url : undefined,
      failureReason:
        typeof detail.failure_reason === 'string'
          ? detail.failure_reason
          : typeof detail.error_message === 'string'
            ? detail.error_message
            : undefined,
      raw: detail
    };
  }
}
