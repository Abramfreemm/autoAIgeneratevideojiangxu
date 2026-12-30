import { JiangxuError } from '../shared/errors.ts';
import type { ShelfQuery } from '../shared/archive.ts';
import type { StudioService } from './service.ts';

type Raw = Record<string, unknown>;

type Second<K extends keyof StudioService> = StudioService[K] extends (
  sessionId: string,
  args: infer A,
  ...rest: never[]
) => unknown
  ? A
  : never;

/** Typed argument shapes per host action. Derived from the service facade. */
export interface ActionArgs {
  home: Record<string, never>;
  view: { workspaceDir?: string };
  archive: ShelfQuery;
  list_projects: { name: string; workspaceDir?: string };
  refresh_models: { workspaceDir?: string };
  build_plan: Second<'buildPlan'>;
  bind_reference: Second<'bindReference'>;
  auto_fill_blocked: Second<'autoFillBlocked'>;
  add_extra_reference: Second<'addExtraReference'>;
  remove_extra_reference: Second<'removeExtraReference'>;
  update_direction: Second<'updateDirection'>;
  read_shots: Second<'readShots'>;
  direct_shots: Second<'directShots'>;
  queue_preview: Second<'queuePreview'>;
  quote_batch: Second<'quoteBatch'>;
  submit_batch: Second<'submitBatch'>;
  sync_jobs: Second<'syncJobs'>;
  sync_report: Second<'syncReport'>;
  ensure_snippet: Second<'ensureSnippet'>;
  download_videos: Second<'downloadVideos'>;
  inspect_assets: Second<'inspectAssets'>;
  preview_local_image: Second<'previewLocalImage'>;
  preview_asset_naming: Second<'previewAssetNaming'>;
  asset_upload_progress: Second<'assetUploadProgress'>;
  clear_cloud_project: Second<'clearCloudProject'>;
  rename_upload_assets: Second<'renameAndUploadAssets'>;
  upload_assets_from_folder: Second<'uploadAssetFolder'>;
  upload_single_asset: Second<'uploadSingleAsset'>;
  upload_single_asset_data: Second<'uploadSingleAssetData'>;
  select_project: Second<'selectProject'>;
  export_issue_report: Second<'exportIssueReport'>;
  refresh_assets: Second<'refreshAssets'>;
  blocking_plate: Second<'setBlockingPlate'>;
  ensure_output_dir: Second<'ensureOutputDir'>;
  auto_log: Second<'appendAutoLog'>;
  auto_log_read: Second<'readAutoLog'>;
}

export type ActionName = keyof ActionArgs;

type FieldType =
  'string' | 'stringOrNull' | 'boolean' | 'number' | 'enum' | 'stringArray' | 'stringOrNumberArray' | 'rows';

interface FieldSpec {
  type: FieldType;
  required?: boolean;
  integer?: boolean;
  min?: number;
  max?: number;
  nonEmpty?: boolean;
  unique?: boolean;
  values?: readonly string[];
}

type ObjectSpec = Record<string, FieldSpec>;

const ASSET_KINDS = ['character', 'scene', 'item', 'reference'] as const;

function readObject(raw: unknown, action: string): Raw {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new JiangxuError('INVALID_INPUT', `参数 ${action} 必须是对象`);
  }
  return raw as Raw;
}

function invalid(action: string, key: string, expected: string): never {
  throw new JiangxuError('INVALID_INPUT', `参数 ${action}.${key} 无效：应为${expected}`);
}

function checkValue(action: string, key: string, value: unknown, spec: FieldSpec): unknown {
  switch (spec.type) {
    case 'string':
      if (typeof value !== 'string') invalid(action, key, '字符串');
      if (spec.nonEmpty && (value as string).trim().length === 0) invalid(action, key, '非空字符串');
      return value;
    case 'stringOrNull':
      if (value !== null && typeof value !== 'string') invalid(action, key, '字符串或 null');
      return value;
    case 'boolean':
      if (typeof value !== 'boolean') invalid(action, key, '布尔值');
      return value;
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) invalid(action, key, '数字');
      const n = value as number;
      if (spec.integer && !Number.isSafeInteger(n)) invalid(action, key, '整数');
      if (spec.min !== undefined && n < spec.min) invalid(action, key, `不小于 ${spec.min} 的数字`);
      if (spec.max !== undefined && n > spec.max) invalid(action, key, `不大于 ${spec.max} 的数字`);
      return n;
    }
    case 'enum':
      if (typeof value !== 'string' || !(spec.values ?? []).includes(value)) {
        invalid(action, key, `以下之一：${(spec.values ?? []).join(' / ')}`);
      }
      return value;
    case 'stringArray': {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
        invalid(action, key, '字符串数组');
      }
      const list = value as string[];
      if (spec.nonEmpty && list.length === 0) invalid(action, key, '非空字符串数组');
      if (spec.unique && new Set(list).size !== list.length) invalid(action, key, '不重复的字符串数组');
      return list;
    }
    case 'stringOrNumberArray': {
      if (typeof value === 'string') return value;
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' && typeof v !== 'number')) {
        invalid(action, key, '字符串或字符串/数字数组');
      }
      return value;
    }
    case 'rows': {
      if (!Array.isArray(value) || value.length === 0) invalid(action, key, '非空的镜头行数组');
      const rows = value.map((item, index) => {
        const row = readObject(item, `${action}.${key}[${index}]`);
        if (typeof row.id !== 'string' || typeof row.direction !== 'string') {
          invalid(action, `${key}[${index}]`, '包含 id 和 direction 字符串的对象');
        }
        return { id: row.id as string, direction: row.direction as string };
      });
      return rows;
    }
  }
}

function parseSpec(action: string, raw: unknown, spec: ObjectSpec): Record<string, unknown> {
  const source = readObject(raw, action);
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(spec)) {
    const value = source[key];
    if (value === undefined) {
      if (field.required) throw new JiangxuError('INVALID_INPUT', `缺少参数 ${action}.${key}`);
      continue;
    }
    out[key] = checkValue(action, key, value, field);
  }
  return out;
}

const str = (extra: Partial<FieldSpec> = {}): FieldSpec => ({ type: 'string', ...extra });
const bool = (extra: Partial<FieldSpec> = {}): FieldSpec => ({ type: 'boolean', ...extra });
const int = (extra: Partial<FieldSpec> = {}): FieldSpec => ({ type: 'number', integer: true, ...extra });
const kind = (): FieldSpec => ({ type: 'enum', values: ASSET_KINDS });
const workspace = (): FieldSpec => str();

const SPECS: Record<ActionName, ObjectSpec> = {
  home: {},
  view: { workspaceDir: workspace() },
  archive: {
    action: { type: 'enum', values: ['list', 'read', 'save', 'store', 'delete'], required: true },
    kind: { type: 'enum', values: ['current', 'snapshot', 'script'] },
    script: str(),
    workspaceDir: workspace(),
    query: str(),
    revision: str(),
    id: str(),
    offset: int({ min: 0 })
  },
  list_projects: { name: str(), workspaceDir: workspace() },
  refresh_models: { workspaceDir: workspace() },
  build_plan: {
    script: str({ required: true, nonEmpty: true }),
    previewOnly: bool(),
    expectedRevision: { type: 'stringOrNull' },
    expectedProposal: str(),
    mode: { type: 'enum', values: ['workbench', 'flexible'] },
    templateId: str(),
    episodeSelection: { type: 'stringOrNumberArray' },
    allowMissingAssets: bool(),
    outputDir: str(),
    snippetStrategy: { type: 'enum', values: ['episode', 'dedicated'] },
    modelCode: str(),
    aspectRatio: str(),
    resolution: str(),
    sound: { type: 'enum', values: ['on', 'off'] },
    maxSeconds: int({ min: 4, max: 45 }),
    customStyle: str(),
    projectId: int({ min: 1 }),
    workspaceDir: workspace()
  },
  bind_reference: {
    revision: str({ required: true }),
    shotId: str({ required: true }),
    slotKey: str({ required: true }),
    refKey: str({ required: true }),
    scope: { type: 'enum', values: ['shot', 'scene', 'episode', 'all'] },
    workspaceDir: workspace()
  },
  auto_fill_blocked: {
    revision: str({ required: true }),
    scope: { type: 'enum', values: ['shot', 'scene'] },
    workspaceDir: workspace()
  },
  add_extra_reference: {
    revision: str({ required: true }),
    shotId: str({ required: true }),
    refKey: str({ required: true }),
    workspaceDir: workspace()
  },
  remove_extra_reference: {
    revision: str({ required: true }),
    shotId: str({ required: true }),
    refKey: str({ required: true }),
    workspaceDir: workspace()
  },
  update_direction: {
    revision: str({ required: true }),
    shotId: str({ required: true }),
    direction: str({ required: true }),
    prefix: str(),
    source: str(),
    workspaceDir: workspace()
  },
  read_shots: {
    offset: int({ min: 0 }),
    limit: int({ min: 1, max: 50 }),
    shotIds: { type: 'stringArray', nonEmpty: true },
    workspaceDir: workspace()
  },
  direct_shots: {
    revision: str({ required: true }),
    rows: { type: 'rows', required: true },
    workspaceDir: workspace()
  },
  queue_preview: {
    workspaceDir: workspace(),
    limit: int({ min: 1, max: 50 }),
    shotIds: { type: 'stringArray', nonEmpty: true },
    offset: int({ min: 0 })
  },
  quote_batch: {
    revision: str({ required: true }),
    shotIds: { type: 'stringArray', required: true, nonEmpty: true },
    projectId: int({ required: true, min: 1 }),
    workspaceDir: workspace()
  },
  submit_batch: {
    token: str({ required: true, nonEmpty: true }),
    maxBudgetPoints: int({ required: true, min: 0 }),
    workspaceDir: workspace()
  },
  sync_jobs: { downloadVideos: bool(), outputDir: str(), workspaceDir: workspace() },
  sync_report: {
    workspaceDir: workspace(),
    projectId: int({ min: 1 }),
    downloadVideos: bool(),
    outputDir: str(),
    pollOnly: bool(),
    offset: int({ min: 0 })
  },
  ensure_snippet: { workspaceDir: workspace() },
  download_videos: {
    workspaceDir: workspace(),
    projectId: int({ min: 1 }),
    outputDir: str(),
    requestIds: { type: 'stringArray', nonEmpty: true, unique: true },
    all: bool()
  },
  inspect_assets: { workspaceDir: workspace(), online: bool(), offset: int({ min: 0 }), query: str() },
  preview_local_image: { localPath: str({ required: true, nonEmpty: true }), workspaceDir: workspace() },
  preview_asset_naming: { script: str(), workspaceDir: workspace() },
  asset_upload_progress: { workspaceDir: workspace() },
  clear_cloud_project: { projectId: int({ min: 1 }), workspaceDir: workspace() },
  rename_upload_assets: {
    script: str({ required: true, nonEmpty: true }),
    digest: str({ required: true, nonEmpty: true }),
    projectId: int({ min: 1 }),
    workspaceDir: workspace()
  },
  upload_assets_from_folder: {
    folderPath: str({ required: true, nonEmpty: true }),
    projectId: int({ min: 1 }),
    defaultKind: kind(),
    skipExisting: bool(),
    dryRun: bool(),
    expectedScanDigest: str(),
    verifyListed: bool(),
    workspaceDir: workspace()
  },
  upload_single_asset: {
    filePath: str({ required: true, nonEmpty: true }),
    kind: kind(),
    name: str(),
    projectId: int({ min: 1 }),
    verifyListed: bool(),
    workspaceDir: workspace()
  },
  upload_single_asset_data: {
    fileName: str({ required: true, nonEmpty: true }),
    dataBase64: str({ required: true, nonEmpty: true }),
    kind: kind(),
    name: str(),
    projectId: int({ min: 1 }),
    verifyListed: bool(),
    workspaceDir: workspace()
  },
  select_project: {
    projectId: int({ required: true, min: 1 }),
    workspaceDir: workspace(),
    replaceRevision: str()
  },
  export_issue_report: { workspaceDir: workspace() },
  refresh_assets: {
    workspaceDir: workspace(),
    revision: str(),
    acknowledgeRestore: bool(),
    previewOnly: bool(),
    expectedProposal: str()
  },
  blocking_plate: {
    revision: str({ required: true }),
    shotId: str({ required: true }),
    action: { type: 'enum', values: ['render', 'remove'], required: true },
    workspaceDir: workspace()
  },
  ensure_output_dir: { dir: str(), workspaceDir: workspace() },
  auto_log: {
    workspaceDir: workspace(),
    type: str({ required: true, nonEmpty: true }),
    message: str({ required: true, nonEmpty: true }),
    planRevision: str(),
    shotIds: { type: 'stringArray', nonEmpty: true },
    totalPoints: int({ min: 0 }),
    spent: int({ min: 0 }),
    error: str()
  },
  auto_log_read: { workspaceDir: workspace(), limit: int({ min: 1, max: 500 }) }
};

/**
 * Validate untrusted action arguments at the RPC / agent-tool boundary.
 * Only known fields are copied; wrong primitive types, missing required fields
 * and out-of-range numbers are rejected with INVALID_INPUT before any work.
 */
export function parseActionArgs<K extends ActionName>(action: K, raw: unknown): ActionArgs[K] {
  return parseSpec(action, raw, SPECS[action]) as ActionArgs[K];
}
