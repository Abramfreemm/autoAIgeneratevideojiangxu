export type LingjuServerId = 'production' | 'test';

export type AssetKind = 'character' | 'scene' | 'item' | 'reference';

export type ReferenceSlotKind = AssetKind | 'tail_frame' | 'blocking_plate';

export type MatchConfidence = 'manual' | 'exact' | 'normalized' | 'memory' | 'ambiguous' | 'missing';

export type PlanMode = 'workbench' | 'flexible';

export type SnippetStrategy = 'episode' | 'dedicated';

export type VideoJobStatus =
  'submission_unknown' | 'preparing_references' | 'pending' | 'processing' | 'succeeded' | 'failed' | 'rejected';

export interface LingjuConnectionState {
  status: 'connected' | 'login_required' | 'error';
  server: LingjuServerId;
  baseUrl: string;
  workbenchUrl: string;
  accountId?: string;
  accountName?: string;
  accountKey?: string;
  points?: number | null;
  message?: string;
}

export interface LingjuProjectSummary {
  id: number;
  name: string;
  workflow: number;
  type: number;
  styleType: number;
  coverUrl?: string;
  imgCount?: number;
  videoCount?: number;
  updatedAt?: string;
  workbenchUrl: string;
}

export interface LingjuSnippet {
  id: number;
  projectId: number;
  name: string;
  remark: string;
  status: number;
}

export interface ModelFormOption {
  label: string;
  value: string | number | boolean;
}

export interface ModelFormField {
  field: string;
  label: string;
  type: string;
  required: boolean;
  calcPoint: boolean;
  defaultValue?: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  options: ModelFormOption[];
}

export interface ModelReferenceSpec {
  isSupport: boolean;
  minFiles: number;
  maxFiles: number;
  calcPoint: boolean;
  maxSize?: number;
  maxDuration?: number;
  minDuration?: number;
}

export interface VideoModelSpec {
  id?: number;
  modelCode: string;
  name: string;
  description: string;
  generateType: number;
  scene: number;
  promptMaxLength: number;
  formConfig: ModelFormField[];
  defaultParams: Record<string, unknown>;
  referenceImages: ModelReferenceSpec;
  referenceVideos: ModelReferenceSpec;
  referenceAudios: ModelReferenceSpec;
  duration: {
    field: string;
    min: number;
    max: number;
    defaultValue: number;
    step: number;
    options: number[];
  };
}

export interface CatalogAsset {
  id: string;
  kind: AssetKind;
  source: 'cloud' | 'local';
  label: string;
  /** Cleaned base entity name (e.g. "塞西莉亚" from "塞西莉亚 16-2、17-1") */
  baseName: string;
  /** Normalized state / costume / time-of-day tag (e.g. "夜", "工装") */
  state: string;
  /** Optional scene/episode tags extracted from online asset names */
  sceneTags: string[];
  url?: string;
  localPath?: string;
  /** Canonical UI identifier: cloud uses "cloud/<kind>/<label>#<id>", local uses relative path */
  refKey: string;
  digest: string;
  projectId?: number;
}

export interface PromptTemplate {
  id: string;
  name: string;
  version: number;
  aspectRatio: string;
  description: string;
  body: string;
  /** Dialogue language selected when compiling prompts from bilingual scripts */
  dialogueLanguage?: 'zh' | 'en';
  /** Reference tag notation override for prompt guide */
  referenceSyntax?: '@图' | '@图片' | 'default';
  /** Prompt layout style for script/beat formatting */
  promptLayout?: 'standard' | 'overseas-shot-table';
}

export interface ActorPosition {
  x: number;
  y: number;
  z: number;
  angle: number;
  pose: string;
  at?: string;
}

export interface ScriptBeat {
  line: number;
  startSec: number;
  endSec: number;
  cue: string;
  text: string;
}

export interface ResolvedReference {
  slotKey: string;
  kind: ReferenceSlotKind;
  name: string;
  label: string;
  state?: string;
  source: 'cloud' | 'local' | 'tail_frame';
  refKey: string;
  assetId?: string;
  url?: string;
  localPath?: string;
  digest?: string;
  color?: string;
  confidence: MatchConfidence;
  choices: string[];
  locked: boolean;
  extra?: boolean;
  sourceTaskId?: string;
}

export interface ShotIssue {
  code:
    | 'MISSING_ASSET'
    | 'AMBIGUOUS_ASSET'
    | 'DUPLICATE_ASSET'
    | 'WAITING_TAIL_FRAME'
    | 'TAIL_FRAME_MODIFIED'
    | 'BLOCKING_REVIEW_REQUIRED'
    | 'NO_COMPATIBLE_MODEL'
    | 'PROMPT_TOO_LONG'
    | 'BEAT_TOO_LONG'
    | 'EDIT_NEEDS_REVIEW'
    | 'EXTRA_ASSET_INVALID';
  severity: 'error' | 'warning';
  message: string;
  slotKey?: string;
}

export interface ShotPlan {
  id: string;
  episode: number;
  segmentNo: number;
  scene: string;
  heading: string;
  place: string;
  timeOfDay: string;
  source: string;
  beats: ScriptBeat[];
  estimatedSeconds: number;
  duration: number;
  modelCode: string;
  modelName: string;
  modelParams: Record<string, unknown>;
  references: ResolvedReference[];
  prefix: string;
  direction: string;
  prompt: string;
  baseDigest: string;
  axisSummary: string;
  positions: Record<string, ActorPosition>;
  voiceOnly: string[];
  lineage: string;
  previousShotId?: string;
  previousLineage?: string;
  issues: ShotIssue[];
}

export interface BlockingRevisionConfig {
  lead?: string;
  main?: string[];
  aliases?: Record<string, string>;
  kinds?: Record<string, '男' | '女' | '婴'>;
  cast?: Record<string, string>;
  places?: Record<string, string>;
  scenePlaces?: Record<string, string>;
  layouts?: Record<string, string | RoomTemplate>;
  shots?: Record<string, Partial<BlockingShotInput>>;
}

export interface RoomAnchor {
  name: string;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
}

export interface RoomTemplate {
  anchors: RoomAnchor[];
  entry: string;
  spots: Record<string, [number, number, number]>;
}

export interface BlockingActorInput {
  name: string;
  pose?: string;
  at?: string;
  x?: number;
  y?: number;
  z?: number;
  angle?: number;
  side?: -1 | 1;
  face?: string;
  age?: number;
  height?: number;
  voice?: string;
  visible?: boolean;
  visualEvidence?: string;
  reason?: string;
  move?: boolean;
  support?: string;
  vehiclePose?: string;
}

export interface BlockingEventInput {
  id?: string;
  title?: string;
  line?: number;
  enter?: Array<string | BlockingActorInput>;
  exit?: string[];
  voice?: string[];
  poses?: Record<string, string>;
  to?: Record<string, string>;
  resume?: string;
  inferred?: boolean;
}

export interface BlockingShotInput {
  id: string;
  ep: number;
  scene: string;
  place: string;
  location: string;
  time: string;
  title: string;
  line: number;
  formation?: '固定' | '对峙' | '围桌' | '围观' | '床边' | '会谈' | '车内';
  focus?: string;
  anchors?: RoomAnchor[];
  actors: BlockingActorInput[];
  voiceOnly: string[];
  voOnScreen?: string[];
  events?: BlockingEventInput[];
  continueFrom?: string;
  inheritCast?: boolean;
  inferred?: boolean;
}

export interface BlockingStageState {
  id: string;
  ep: number;
  scene: string;
  heading: string;
  place: string;
  timeOfDay: string;
  line: number;
  listed: string[];
  present: string[];
  voiceOnly: string[];
  status: '独立' | '复用' | '无实体' | '待修';
  positions: Record<string, ActorPosition>;
  before?: Record<string, ActorPosition>;
  transitionLine?: number;
  /** Numbered inserts are scoped to the original script lines, not to segment boundaries. */
  inserts?: Record<number, { index: number; names: string[] }>;
  body: Array<[number, string]>;
  /** English translation lines keyed by the primary Chinese line number (bilingual scripts) */
  translations?: Record<number, string>;
  inferred: boolean;
}

export interface PlanOptions {
  script: string;
  mode: PlanMode;
  templateId: string;
  /** Selected 1-based episode numbers; undefined/empty means the whole script */
  episodeSelection?: number[];
  /** When true, missing/ambiguous asset slots are skipped instead of blocking generation */
  allowMissingAssets?: boolean;
  /** Workspace-relative folder for saved finished videos and extracted tail frames */
  outputDir?: string;
  modelCode?: string;
  aspectRatio?: string;
  resolution?: string;
  sound?: 'on' | 'off';
  maxSeconds?: number;
  snippetStrategy?: SnippetStrategy;
  customStyle?: string;
  bindings?: Record<string, Record<string, string>>;
  extras?: Record<string, string[]>;
  blockingPlates?: Record<string, { layoutDigest: string; relativePath: string; digest: string }>;
  /** Only explicit, successful online refresh can acknowledge a migrated asset snapshot. */
  catalogReview?: { ownerScope: string; scriptDigest: string; originalRevision: string };
  edits?: Record<string, { baseDigest: string; direction: string; prefix?: string; source?: string }>;
}

export interface TailFrameCacheEntry {
  lineage: string;
  sourceTaskId: string;
  sourceShotId: string;
  relativePath: string;
  digest: string;
  extractedAt: number;
  offsetSeconds: number;
  videoRelativePath?: string;
  nextShotId?: string;
  uploadedUrl?: string;
  referenceAssetTaskId?: string;
  referenceAssetName?: string;
}

export interface ProjectPlan {
  schemaVersion: 1;
  revision: string;
  planKey: string;
  workspaceRoot: string;
  scriptName: string;
  sourceDigest: string;
  mode: PlanMode;
  templateId: string;
  templateVersion?: number;
  ownerScope: string;
  selectedProject?: LingjuProjectSummary;
  snippetStrategy?: SnippetStrategy;
  shots: ShotPlan[];
  assetsCatalog: CatalogAsset[];
  colors: Record<string, string>;
  blockingReport: string;
  syncNotes: string[];
  createdAt: number;
  availableEpisodes?: number[];
  episodeSelection?: number[];
}

export interface QuoteItem {
  shotId: string;
  episode: number;
  segmentNo: number;
  scene: string;
  lineage: string;
  modelCode: string;
  modelName: string;
  duration: number;
  requestId: string;
  fingerprint: string;
  costPoints: number;
  minCostPoints: number;
  maxCostPoints: number;
  parameters: Record<string, unknown>;
  referenceUrls: string[];
  retryOf?: string;
}

export interface BatchQuote {
  token: string;
  ownerScope: string;
  planRevision: string;
  project: LingjuProjectSummary;
  createdAt: number;
  expiresAt: number;
  totalPoints: number;
  currentPoints: number | null;
  skippedCount: number;
  items: QuoteItem[];
}

/** Persistent audit trail entry for the full-auto production loop. */
export interface AutoRunLogEntry {
  at: number;
  type: string;
  message: string;
  planRevision?: string;
  shotIds?: string[];
  totalPoints?: number;
  spent?: number;
  error?: string;
}

export interface VideoJobRecord {
  requestId: string;
  ownerScope: string;
  projectId: number;
  snippetId: number;
  snippetName: string;
  shotId: string;
  episode: number;
  segmentNo: number;
  scene: string;
  lineage: string;
  fingerprint: string;
  modelCode: string;
  duration: number;
  taskName?: string;
  prompt: string;
  referenceUrls: string[];
  taskId?: string;
  status: VideoJobStatus;
  costPoints: number;
  videoUrl?: string;
  downloadedPath?: string;
  videoLocalPath?: string;
  tailFrameAssetUrl?: string;
  tailFrameAssetName?: string;
  tailFrameAssetError?: string;
  error?: string;
  syncError?: string;
  createdAt: number;
  updatedAt: number;
}

export interface IssueReportExport {
  markdownPath: string;
  jsonPath: string;
  relativeMarkdownPath: string;
  totalShots: number;
  blockingShots: number;
  warningShots: number;
  generatedAt: string;
}

export interface StudioViewSnapshot {
  planningVersion?: 2;
  recent?: Array<{ path: string; projectId: number; script: string; shots: number }>;
  workspaceRoot: string;
  connection: LingjuConnectionState;
  selectedProject?: LingjuProjectSummary;
  dedicatedSnippetName?: string;
  scripts: string[];
  models: Array<{
    modelCode: string;
    name: string;
    minDuration: number;
    maxDuration: number;
    maxImages: number;
    resolutions: string[];
    aspectRatios: string[];
    supportsSound: boolean;
    requiresLingmengBinding: boolean;
  }>;
  templates: Array<{
    id: string;
    name: string;
    version: number;
    aspectRatio: string;
    description: string;
    body: string;
  }>;
  options: Partial<PlanOptions>;
  plan: ProjectPlan | null;
  jobs: VideoJobRecord[];
  restored?: Array<{ path: string; projectId: number; name: string; restoredRevision: string }>;
  notice?: string;
}

/** Landing-page data for a fresh conversation; never reads or selects a workspace. */
export interface StudioHomeSnapshot {
  planningVersion: 2;
  connection: LingjuConnectionState;
  templates: StudioViewSnapshot['templates'];
  models: StudioViewSnapshot['models'];
  recent: NonNullable<StudioViewSnapshot['recent']>;
  restored: NonNullable<StudioViewSnapshot['restored']>;
}
