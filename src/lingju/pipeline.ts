import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type {
  BatchQuote,
  LingjuProjectSummary,
  ProjectPlan,
  QuoteItem,
  ShotPlan,
  TailFrameCacheEntry,
  VideoJobRecord,
  VideoModelSpec
} from '../shared/types.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { assertCondition, JiangxuError } from '../shared/errors.ts';
import type { LingjuClient } from './client.ts';
import type { LingjuUploader } from './uploader.ts';
import type { LingmengBindingManager } from './bindings.ts';
import type { StudioRepository } from '../storage/repository.ts';
import { assertPathInsideWorkspace } from '../core/planner.ts';
import { buildPointsEstimatePayload, requiresLingmengBinding } from '../core/model-resolver.ts';

export interface PipelineContext {
  workspaceRoot: string;
  ownerScope: string;
  project: LingjuProjectSummary;
  client: LingjuClient;
  uploader: LingjuUploader;
  bindingManager: LingmengBindingManager;
  repository: StudioRepository;
  modelPool: VideoModelSpec[];
}

function quoteFingerprint(
  ownerScope: string,
  shot: ShotPlan,
  modelCode: string,
  params: Record<string, unknown>,
  digests: string[]
): string {
  return sha256Hex([ownerScope, shot.episode, shot.segmentNo, shot.prompt, modelCode, params, digests]);
}

export function dedicatedSnippetName(ownerScope: string): string {
  return `匠序自动制作-${ownerScope.slice(0, 12)}`;
}

export function legacyDedicatedSnippetName(ownerScope: string): string {
  return `镜序自动制作-${ownerScope.slice(0, 12)}`;
}

export async function ensureDedicatedSnippet(ctx: PipelineContext): Promise<{ id: number; name: string }> {
  const name = dedicatedSnippetName(ctx.ownerScope);
  const snippets = await ctx.client.listSnippets(ctx.project.id);
  const existing = snippets.filter((s) => s.name === name);
  assertCondition(existing.length <= 1, 'PLATFORM_API_ERROR', '专属片段存在重名，请人工核实');
  if (existing.length === 1 && Number.isFinite(existing[0]!.id) && existing[0]!.id > 0) {
    return { id: existing[0]!.id, name };
  }
  // Migrate the legacy "镜序自动制作-..." folder in place (same snippet id) so
  // earlier videos and the new generation stay in one folder after the rename.
  if (existing.length === 0) {
    const legacyName = legacyDedicatedSnippetName(ctx.ownerScope);
    const legacy = snippets.filter((s) => s.name === legacyName);
    assertCondition(legacy.length <= 1, 'PLATFORM_API_ERROR', '旧版专属片段存在重名，请人工核实');
    if (legacy.length === 1 && Number.isFinite(legacy[0]!.id) && legacy[0]!.id > 0) {
      await ctx.client.updateSnippet(ctx.project.id, legacy[0]!.id, { name });
      return { id: legacy[0]!.id, name };
    }
  }
  const created = await ctx.client.createSnippet(ctx.project.id, name, `jiangxu:${randomUUID()}`);
  assertCondition(created.id > 0, 'PLATFORM_API_ERROR', '创建专属片段后未返回有效 ID');
  return { id: created.id, name };
}

export async function createBatchQuote(
  ctx: PipelineContext,
  plan: ProjectPlan,
  selectedShotIds: string[]
): Promise<BatchQuote> {
  assertCondition(
    plan.ownerScope === ctx.ownerScope,
    'SCOPE_CHANGED',
    '工程所属账号或项目已变化，请重新同步图库并编排'
  );
  assertCondition(selectedShotIds.length > 0, 'INVALID_INPUT', '请至少选择一个镜头段');

  const uniqueIds = [...new Set(selectedShotIds)];
  assertCondition(uniqueIds.length === selectedShotIds.length, 'INVALID_INPUT', '所选镜头段包含重复项');

  const history = ctx.repository.listJobsByOwner(ctx.ownerScope);
  const selectedShots: ShotPlan[] = [];
  for (const id of uniqueIds) {
    const shot = plan.shots.find((s) => s.id === id);
    assertCondition(shot, 'INVALID_INPUT', `找不到所选镜头：${id}`);
    selectedShots.push(shot);
  }

  // Validate workspace script hasn't changed since planning
  const scriptAbs = await assertPathInsideWorkspace(ctx.workspaceRoot, plan.scriptName);
  const scriptBytes = await readFile(scriptAbs);
  assertCondition(sha256Hex(scriptBytes) === plan.sourceDigest, 'REVISION_CONFLICT', '原稿已改动，请重新编排后再核算');

  const localFileCache = new Map<string, { filePath: string; digest: string }>();
  const uploadedUrlByDigest = new Map<string, string>();
  const quoteItems: QuoteItem[] = [];
  const pendingQuotes: Array<{
    shot: ShotPlan;
    model: VideoModelSpec;
    estimatePayload: Record<string, unknown>;
    fullParams: Record<string, unknown>;
    name: string;
    requestId: string;
    fingerprint: string;
    pastAttempts: VideoJobRecord[];
    orderedUrls: string[];
  }> = [];
  let skippedCount = 0;
  let currentPoints: number | null = null;
  function includeEstimate(estimate: Awaited<ReturnType<LingjuClient['estimateBatchCalculate']>>) {
    assertCondition(estimate.canSubmit, 'BUDGET_EXCEEDED', '平台未允许提交该批次，请检查可用积分或减少勾选数量');
    if (estimate.currentPoints != null) currentPoints = Math.min(currentPoints ?? Infinity, estimate.currentPoints);
  }

  for (const shot of selectedShots) {
    const blockingIssues = shot.issues.filter((i) => i.severity === 'error');
    assertCondition(
      blockingIssues.length === 0,
      'INVALID_INPUT',
      `${shot.id} 存在未解决阻塞：${blockingIssues.map((i) => i.message).join('；')}`
    );
    assertCondition(Boolean(shot.modelCode), 'INVALID_INPUT', `${shot.id} 尚未绑定可用视频模型`);
    const model = ctx.modelPool.find((m) => m.modelCode === shot.modelCode);
    assertCondition(Boolean(model), 'INVALID_INPUT', `模型 ${shot.modelCode} 不在当前实时目录中，请刷新模型后重排`);

    assertCondition(
      shot.prompt.length <= model!.promptMaxLength,
      'INVALID_INPUT',
      `${shot.id} 提示词超过当前模型上限，请缩短后再核价`
    );
    const pendingUnknown = history.find(
      (j) => j.status === 'submission_unknown' && j.episode === shot.episode && j.segmentNo === shot.segmentNo
    );
    assertCondition(
      !pendingUnknown,
      'SUBMISSION_UNKNOWN',
      `${shot.id} 存在未核对回执（requestId=${pendingUnknown?.requestId}），禁止重复提交，请先执行同步核对`
    );

    const referenceDigests: string[] = [];
    const referenceUrls: string[] = [];
    const filesToUpload: Array<{ digest: string; filePath: string }> = [];

    for (const ref of shot.references) {
      assertCondition(
        Boolean(ref.url || ref.localPath),
        'INVALID_INPUT',
        `${shot.id} 参考图 ${ref.slotKey} 未绑定有效素材`
      );
      if (ref.url) {
        assertCondition(
          Boolean(ref.digest),
          'INVALID_INPUT',
          `${shot.id} 云端参考图 ${ref.slotKey} 缺少校验摘要，请重新同步图库`
        );
        referenceDigests.push(sha256Hex(ref.url));
        referenceUrls.push(ref.url);
      } else {
        const localPath = ref.localPath!;
        let entry = localFileCache.get(localPath);
        if (!entry) {
          const abs = await assertPathInsideWorkspace(ctx.workspaceRoot, localPath);
          const bytes = await readFile(abs);
          assertCondition(bytes.length > 0, 'INVALID_INPUT', `本地参考图为空：${localPath}`);
          const digest = sha256Hex(bytes);
          entry = { filePath: abs, digest };
          localFileCache.set(localPath, entry);
        }
        assertCondition(
          !ref.digest || ref.digest === entry.digest,
          'REVISION_CONFLICT',
          `本地图片已变化，请重新编排：${localPath}`
        );
        referenceDigests.push(entry.digest);
        filesToUpload.push({ digest: entry.digest, filePath: entry.filePath });
      }
    }

    assertCondition(
      new Set(referenceDigests).size === referenceDigests.length,
      'INVALID_INPUT',
      `${shot.id} 多个参考槽位对应完全相同的图片内容`
    );

    const fingerprint = quoteFingerprint(ctx.ownerScope, shot, shot.modelCode, shot.modelParams, referenceDigests);
    const pastAttempts = history.filter((j) => j.fingerprint === fingerprint).sort((a, b) => b.createdAt - a.createdAt);

    if (pastAttempts.some((j) => !['failed', 'rejected'].includes(j.status))) {
      skippedCount++;
      continue;
    }

    const requestId = sha256Hex([fingerprint, pastAttempts.length]);
    for (const f of filesToUpload) {
      if (!uploadedUrlByDigest.has(f.digest)) {
        const uploaded = await ctx.uploader.uploadFile(f.filePath);
        assertCondition(uploaded.sha256 === f.digest, 'INVALID_INPUT', '上传过程中本地素材发生变化');
        uploadedUrlByDigest.set(f.digest, uploaded.url);
      }
    }

    // Rebuild ordered referenceUrls preserving upload order for local slots
    const orderedUrls: string[] = [];
    for (const ref of shot.references) {
      if (ref.url) {
        orderedUrls.push(ref.url);
      } else {
        const digest = referenceDigests.find((d, i) => {
          // Resolve by matching local file location in sequence
          return i >= 0 && d === localFileCache.get(ref.localPath!)?.digest;
        });
        const url = digest ? uploadedUrlByDigest.get(digest)! : '';
        assertCondition(Boolean(url), 'INVALID_INPUT', `未能取得本地上传地址：${ref.slotKey}`);
        orderedUrls.push(url);
      }
    }
    assertCondition(
      new Set(orderedUrls).size === orderedUrls.length,
      'INVALID_INPUT',
      `${shot.id} 上传后的参考图地址出现重复`
    );

    // Ensure Lingmeng asset bindings if applicable
    if (requiresLingmengBinding(model!.modelCode)) {
      const bindRes = await ctx.bindingManager.ensureBound(model!.modelCode, ctx.project.id, orderedUrls);
      if (!bindRes.ready) {
        if (bindRes.failedUrl) {
          throw new JiangxuError('ASSET_BINDING_FAILED', `灵梦资产绑定失败：${bindRes.failedUrl}`);
        }
        throw new JiangxuError('ASSET_BINDING_PENDING', '灵梦参考图仍在准备中，请稍后重新核算');
      }
    }

    const estimatePayload = buildPointsEstimatePayload(model!, shot.modelParams, orderedUrls);
    const fullParams: Record<string, unknown> = {
      ...shot.modelParams,
      model: model!.modelCode,
      prompt: shot.prompt,
      reference_images: orderedUrls,
      reference_videos: [],
      reference_audios: []
    };

    const rawName =
      plan.mode === 'workbench' ? shot.id : `第${shot.episode}集-段${shot.segmentNo}-匠序-${requestId.slice(0, 16)}`;
    const name = Array.from(rawName).slice(0, 32).join('');

    pendingQuotes.push({
      shot,
      model: model!,
      estimatePayload,
      fullParams,
      name,
      requestId,
      fingerprint,
      pastAttempts,
      orderedUrls
    });
  }

  // Quote all selected shots in chunks instead of one HTTP round-trip per shot.
  const pushQuoted = (
    p: (typeof pendingQuotes)[number],
    costPoints: number,
    scopeRange: [number, number] | undefined
  ): void => {
    assertCondition(
      !scopeRange || (scopeRange.every((n) => Number.isFinite(n) && n >= 0) && scopeRange[0] <= scopeRange[1]),
      'INVALID_INPUT',
      '平台报价区间无效，请稍后重新核价'
    );
    const minCost = scopeRange ? scopeRange[0] : costPoints;
    const maxCost = scopeRange ? Math.max(scopeRange[1], costPoints) : costPoints;
    quoteItems.push({
      shotId: p.shot.id,
      episode: p.shot.episode,
      segmentNo: p.shot.segmentNo,
      scene: p.shot.scene,
      lineage: p.shot.lineage,
      modelCode: p.model.modelCode,
      modelName: p.model.name,
      duration: p.shot.duration,
      requestId: p.requestId,
      fingerprint: p.fingerprint,
      costPoints: maxCost,
      minCostPoints: minCost,
      maxCostPoints: maxCost,
      parameters: { ...p.fullParams, name: p.name },
      referenceUrls: p.orderedUrls,
      retryOf: p.pastAttempts.find((j) => j.status === 'failed')?.taskId
    });
  };
  const ESTIMATE_CHUNK = 50;
  for (let offset = 0; offset < pendingQuotes.length; offset += ESTIMATE_CHUNK) {
    const chunk = pendingQuotes.slice(offset, offset + ESTIMATE_CHUNK);
    const estimate = await ctx.client.estimateBatchCalculate(chunk.map((p) => p.estimatePayload));
    includeEstimate(estimate);
    const batchOk =
      estimate.costPoints.length === chunk.length && estimate.costPoints.every((n) => Number.isFinite(n) && n >= 0);
    if (batchOk) {
      for (let i = 0; i < chunk.length; i++) {
        pushQuoted(chunk[i]!, estimate.costPoints[i]!, estimate.scopeCostPoints[i]);
      }
      continue;
    }
    if (chunk.length === 1) {
      assertCondition(false, 'INVALID_INPUT', `未获得有效报价或当前账号积分不足：${chunk[0]!.shot.id}`);
    }
    // Defensive fallback: some gateways may not return per-item arrays for a batch.
    for (const p of chunk) {
      const single = await ctx.client.estimateBatchCalculate([p.estimatePayload]);
      includeEstimate(single);
      assertCondition(
        single.costPoints.length === 1 && Number.isFinite(single.costPoints[0]) && single.costPoints[0]! >= 0,
        'INVALID_INPUT',
        `未获得有效报价或当前账号积分不足：${p.shot.id}`
      );
      pushQuoted(p, single.costPoints[0]!, single.scopeCostPoints[0]);
    }
  }

  assertCondition(quoteItems.length > 0, 'INVALID_INPUT', '所选镜头均已存在执行中或成功回执，无需重复提交');

  const now = Date.now();
  const totalPoints = quoteItems.reduce((sum, item) => sum + item.costPoints, 0);
  assertCondition(
    Number.isFinite(totalPoints) && totalPoints >= 0 && (currentPoints == null || totalPoints <= currentPoints),
    'BUDGET_EXCEEDED',
    `本批最高报价 ${totalPoints} 积分，余额不足或报价无效，请减少勾选数量`
  );
  return {
    token: randomUUID(),
    ownerScope: ctx.ownerScope,
    planRevision: plan.revision,
    project: ctx.project,
    createdAt: now,
    expiresAt: now + 30 * 60 * 1000,
    totalPoints,
    currentPoints,
    skippedCount,
    items: quoteItems
  };
}

export async function submitBatchQuote(
  ctx: PipelineContext,
  plan: ProjectPlan,
  batch: BatchQuote,
  token: string,
  maxBudgetPoints: number,
  opts: {
    snippetMap?: Record<string, { id: number; name: string }>;
    onProgress?: (message: string) => void;
  } = {}
): Promise<{ submitted: VideoJobRecord[]; failed: Array<{ shotId: string; error: string }> }> {
  assertCondition(
    batch && batch.ownerScope === ctx.ownerScope && batch.token === token && Date.now() < batch.expiresAt,
    'QUOTE_EXPIRED',
    '报价已失效或已被使用，请重新核算'
  );
  assertCondition(
    Number.isFinite(maxBudgetPoints) && maxBudgetPoints >= batch.totalPoints && maxBudgetPoints >= 0,
    'BUDGET_EXCEEDED',
    `本次预算（${maxBudgetPoints}）低于报价合计（${batch.totalPoints}）`
  );
  // One-time token consumption
  batch.token = '';

  // Verify script hasn't changed after quoting
  const scriptAbs = await assertPathInsideWorkspace(ctx.workspaceRoot, plan.scriptName);
  assertCondition(
    sha256Hex(await readFile(scriptAbs)) === plan.sourceDigest,
    'REVISION_CONFLICT',
    '报价后原稿已变化，请重新编排'
  );

  const snippets = await ctx.client.listSnippets(ctx.project.id);
  const strategy = plan.snippetStrategy ?? 'episode';
  // Default: one snippet per episode (第1集、第2集…), with scene tasks named 1-1, 1-2…
  // Optional: a single dedicated snippet for the whole batch.
  const dedicated = strategy === 'dedicated' ? await ensureDedicatedSnippet(ctx) : undefined;

  // Resolve per-episode snippets once before concurrent workers.
  const episodeSnippets = new Map<number, { id: number; name: string }>();
  if (!dedicated) {
    for (const item of batch.items) {
      if (episodeSnippets.has(item.episode)) continue;
      const epName = `第${item.episode}集`;
      const existing = snippets.filter((s) => s.name === epName);
      assertCondition(
        existing.length <= 1,
        'PLATFORM_API_ERROR',
        `项目中存在多个同名分集片段「${epName}」，请先人工核实`
      );
      if (existing.length === 1) {
        episodeSnippets.set(item.episode, { id: existing[0]!.id, name: epName });
      } else {
        const created = await ctx.client.createSnippet(ctx.project.id, epName, `dsh:episode:${item.episode}`);
        assertCondition(created.id > 0, 'PLATFORM_API_ERROR', '创建分集片段后未返回有效 ID');
        snippets.push(created);
        episodeSnippets.set(item.episode, { id: created.id, name: epName });
      }
    }
  }

  const total = batch.items.length;
  const results: Array<VideoJobRecord | undefined> = new Array(total);
  const failedByIndex = new Map<number, { shotId: string; error: string }>();
  let nextIndex = 0;
  let done = 0;
  let stop = false;

  const submitOne = async (item: BatchQuote['items'][number], index: number): Promise<void> => {
    // Another session/quote may have submitted the same shot while this quote
    // was waiting; never overwrite or duplicate a live receipt.
    const liveJobs = ctx.repository.listJobsByOwner(ctx.ownerScope);
    const duplicate = liveJobs.find(
      (j) =>
        j.requestId === item.requestId ||
        (j.fingerprint === item.fingerprint && !['failed', 'rejected'].includes(j.status))
    );
    if (duplicate) {
      failedByIndex.set(index, {
        shotId: item.shotId,
        error: `已有任务回执（${duplicate.status}${duplicate.taskId ? ` #${duplicate.taskId}` : ''}），已跳过本次重复提交`
      });
      done++;
      opts.onProgress?.(`已跳过重复镜头 ${done} / ${total} · ${item.shotId}`);
      return;
    }

    let snippetId: number;
    let snippetName: string;
    if (dedicated) {
      snippetId = dedicated.id;
      snippetName = dedicated.name;
    } else {
      const ep = episodeSnippets.get(item.episode)!;
      snippetId = ep.id;
      snippetName = ep.name;
    }

    const now = Date.now();
    const jobRecord: VideoJobRecord = {
      requestId: item.requestId,
      ownerScope: ctx.ownerScope,
      projectId: ctx.project.id,
      snippetId,
      snippetName,
      shotId: item.shotId,
      episode: item.episode,
      segmentNo: item.segmentNo,
      scene: item.scene,
      lineage: item.lineage,
      fingerprint: item.fingerprint,
      modelCode: item.modelCode,
      duration: item.duration,
      taskName: String(item.parameters.name ?? ''),
      prompt: String(item.parameters.prompt ?? ''),
      referenceUrls: item.referenceUrls,
      status: 'submission_unknown',
      costPoints: item.costPoints,
      createdAt: now,
      updatedAt: now
    };

    // Persist BEFORE remote submit to guarantee idempotency on crash/network drop
    await ctx.repository.upsertJob(jobRecord);

    try {
      if (requiresLingmengBinding(item.modelCode)) {
        const bindRes = await ctx.bindingManager.ensureBound(item.modelCode, ctx.project.id, item.referenceUrls);
        assertCondition(bindRes.ready, 'ASSET_BINDING_PENDING', '灵梦参考图绑定未完成');
      }

      const payload: Record<string, unknown> = {
        project_id: ctx.project.id,
        snippet_id: snippetId,
        scene: 1,
        module_source: 103,
        generate_type: 6,
        ...item.parameters,
        reference_videos: [],
        reference_audios: []
      };

      const res = await ctx.client.submitVideoTask(payload);
      if (!res.taskId) {
        jobRecord.status = 'submission_unknown';
        jobRecord.error = '平台已响应但未返回 task_id，请先执行同步任务对账，切勿重复提交';
      } else {
        jobRecord.taskId = res.taskId;
        jobRecord.status = 'pending';
        jobRecord.error = undefined;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const httpStatus = err instanceof JiangxuError ? Number(err.details?.httpStatus) : NaN;
      if (
        err instanceof JiangxuError &&
        err.code === 'PLATFORM_API_ERROR' &&
        httpStatus >= 200 &&
        httpStatus < 500 &&
        httpStatus !== 408
      ) {
        jobRecord.status = 'rejected';
      } else {
        jobRecord.status = 'submission_unknown';
      }
      jobRecord.error = message;
      failedByIndex.set(index, { shotId: item.shotId, error: message });
    }
    jobRecord.updatedAt = Date.now();
    await ctx.repository.upsertJob(jobRecord);
    results[index] = jobRecord;
    done++;
    opts.onProgress?.(`已提交 ${done} / ${total} · ${item.shotId}`);

    if (jobRecord.status === 'rejected' || jobRecord.status === 'submission_unknown') {
      failedByIndex.set(index, { shotId: item.shotId, error: jobRecord.error || '回执待核对' });
      stop = true;
    }
  };

  const concurrency = batch.items.some((it) => requiresLingmengBinding(it.modelCode)) ? 1 : Math.min(3, total);
  const worker = async (): Promise<void> => {
    while (!stop) {
      const index = nextIndex++;
      if (index >= total) return;
      await submitOne(batch.items[index]!, index);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const submitted = results.filter((r): r is VideoJobRecord => r?.status === 'pending');
  const failed = [...failedByIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, value]) => value);
  return { submitted, failed };
}

export interface SyncBatchResult {
  jobs: VideoJobRecord[];
  extractedTails: TailFrameCacheEntry[];
  errors: string[];
}

export async function syncOwnerJobs(
  ctx: PipelineContext & { planDir?: string },
  opts: {
    downloadVideos?: boolean;
    pollOnly?: boolean;
    ffmpegPath?: string;
    fetchImpl?: typeof fetch;
    plan?: ProjectPlan;
    signal?: AbortSignal;
    onProgress?: (msg: string) => void;
  } = {}
): Promise<SyncBatchResult> {
  const allJobs = ctx.repository.listJobsByOwner(ctx.ownerScope);
  const extractedTails: TailFrameCacheEntry[] = [];
  const errors: string[] = [];
  const clipCache = new Map<number, Awaited<ReturnType<typeof ctx.client.listClipVideos>>>();

  async function clipsForSnippet(snippetId: number, refresh = false) {
    if (!refresh) {
      const cached = clipCache.get(snippetId);
      if (cached) return cached;
    }
    const data = await ctx.client.listClipVideos(ctx.project.id, snippetId, { page: 1, perPage: 100 });
    clipCache.set(snippetId, data);
    return data;
  }

  const successor = (job: VideoJobRecord) =>
    opts.plan?.mode === 'workbench' && opts.plan.ownerScope === ctx.ownerScope
      ? opts.plan.shots.find((s) => s.previousShotId === job.shotId && s.previousLineage === job.lineage)
      : undefined;
  for (const job of allJobs) {
    opts.signal?.throwIfAborted();
    if (job.status === 'rejected' || job.status === 'failed') continue;
    if (job.status === 'succeeded' && !job.taskId) continue;
    if (opts.pollOnly && !['pending', 'processing', 'submission_unknown'].includes(job.status)) continue;
    if (job.status === 'succeeded' && job.videoUrl) {
      if (!opts.downloadVideos || !successor(job)) continue;
      const existing = ctx.repository.getTailFramesMap().get(job.lineage);
      if (existing) {
        try {
          const file = await assertPathInsideWorkspace(ctx.workspaceRoot, existing.relativePath);
          if (sha256Hex(await readFile(file)) === existing.digest) continue;
        } catch {
          /* missing tail: recreate using the exact source version */
        }
      }
    }

    try {
      // Reconcile unknown submissions by exact unique task name
      if (!job.taskId && job.status === 'submission_unknown') {
        const exactName =
          job.taskName ??
          (job.snippetName === dedicatedSnippetName(ctx.ownerScope) ||
          job.snippetName === legacyDedicatedSnippetName(ctx.ownerScope)
            ? job.shotId
            : '');
        const listed = await clipsForSnippet(job.snippetId, true);
        const usedTaskIds = new Set(allJobs.map((prior) => prior.taskId).filter((id): id is string => Boolean(id)));
        const sameName = listed.items.filter((x) => (!exactName || x.name === exactName) && !usedTaskIds.has(x.id));
        // When the platform response dropped the task id, a name may already exist
        // from an older attempt. Match the candidate created around this submission
        // (same local clock) so a retry can be reconciled without manual lookup.
        const windowStart = job.createdAt - 10 * 60_000;
        const windowEnd = Math.max(Date.now(), job.createdAt + 15 * 60_000);
        const parseTime = (value: string | undefined): number | undefined => {
          if (!value) return undefined;
          const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(value)
            ? `${value.replace(' ', 'T')}+08:00`
            : value.replace(' ', 'T');
          const ms = Date.parse(normalized);
          return Number.isFinite(ms) ? ms : undefined;
        };
        const timed = sameName.filter((x) => {
          const at = parseTime(x.createdAt);
          return at !== undefined && at >= windowStart && at <= windowEnd;
        });
        const candidates = timed.length > 0 ? timed : sameName;
        if (exactName && candidates.length === 1 && candidates[0]!.id) {
          job.taskId = candidates[0]!.id;
          job.syncError = undefined;
        } else if (sameName.length === 1 && sameName[0]!.id) {
          job.taskId = sameName[0]!.id;
          job.syncError = undefined;
        } else {
          job.syncError = `没有唯一可核实的回执（同名候选 ${sameName.length} 个），请在平台核对，切勿重复提交`;
          errors.push(`${job.shotId}：${job.syncError}`);
          await ctx.repository.upsertJob(job);
          continue;
        }
      }

      if (!job.taskId) continue;
      opts.signal?.throwIfAborted();
      opts.onProgress?.(`核对任务 ${job.shotId} (${job.taskId})`);

      // Task status/url live on the clip list item; /api/task/detail only
      // carries metadata, and /api/task/errorInfo carries the failure reason.
      let clipList = await clipsForSnippet(job.snippetId);
      let item = clipList.items.find((x) => x.id === job.taskId);
      if (!item) {
        clipList = await clipsForSnippet(job.snippetId, true);
        item = clipList.items.find((x) => x.id === job.taskId);
      }

      if (!item) {
        job.syncError = `任务列表中暂未找到任务 #${job.taskId}，请稍后重新核对`;
        job.updatedAt = Date.now();
        await ctx.repository.upsertJob(job);
        messagesPush(errors, `${job.shotId}：${job.syncError}`);
        continue;
      }

      if (item.status === 1) {
        let videoUrl = item.url;
        if (!videoUrl) {
          try {
            const detail = await ctx.client.getTaskDetail(job.projectId, job.taskId);
            videoUrl = detail.url;
          } catch {
            videoUrl = undefined;
          }
        }
        job.status = 'succeeded';
        job.videoUrl = videoUrl;
        job.error = undefined;
        job.syncError = videoUrl ? undefined : '平台显示已完成，成片地址尚不可用，请稍后核对';
        if (job.syncError) errors.push(`${job.shotId}：${job.syncError}`);
      } else if (item.status === 3) {
        let message = '';
        try {
          message = (await ctx.client.getTaskErrorInfo(job.projectId, job.taskId)).errorMessage;
        } catch {
          message = '';
        }
        if (!message) {
          try {
            message = (await ctx.client.getTaskDetail(job.projectId, job.taskId)).failureReason ?? '';
          } catch {
            message = '';
          }
        }
        job.status = 'failed';
        job.videoUrl = undefined;
        job.error = message || '平台任务执行失败（未返回具体原因）';
        job.syncError = undefined;
      } else if (item.status === 2) {
        job.status = 'processing';
        job.error = undefined;
        job.syncError = undefined;
      } else {
        job.status = 'pending';
        job.error = undefined;
        job.syncError = undefined;
      }
      job.updatedAt = Date.now();
      await ctx.repository.upsertJob(job);

      if (opts.downloadVideos && job.status === 'succeeded' && job.videoUrl) {
        const nextShot = successor(job);
        if (nextShot && !extractedTails.some((entry) => entry.lineage === job.lineage)) {
          try {
            const { downloadAndExtractTailFrame } = await import('./continuity.ts');
            const planDir = ctx.planDir ?? `匠序/成片与尾帧`;
            const tailName = `${nextShot.id}-尾帧`;
            const tail = await downloadAndExtractTailFrame(job.videoUrl, ctx.workspaceRoot, planDir, {
              signal: opts.signal,
              ffmpegPath: opts.ffmpegPath,
              fetchImpl: opts.fetchImpl,
              extraAllowedHosts: ctx.client.extraAllowedMediaHosts,
              videoFileName: `${job.shotId}-${job.requestId.slice(0, 12)}-成片.mp4`,
              tailFrameName: `${tailName}-${job.requestId.slice(0, 12)}.png`
            });

            // Upload the extracted tail frame to Lingju reference images so the
            // following segment can use it from the asset library.
            let uploadedUrl: string | undefined;
            let referenceAssetTaskId: string | undefined;
            let assetError: string | undefined;
            const assetName = Array.from(tailName).slice(0, 32).join('');
            try {
              const tailAbs = await assertPathInsideWorkspace(ctx.workspaceRoot, tail.relativePath);
              const uploaded = await ctx.uploader.uploadFile(tailAbs);
              const assetRes = await ctx.client.submitUploadedAsset(
                'reference',
                ctx.project.id,
                assetName,
                uploaded.url
              );
              uploadedUrl = uploaded.url;
              referenceAssetTaskId = assetRes.taskId;
            } catch (uploadErr) {
              assetError = uploadErr instanceof Error ? uploadErr.message : String(uploadErr);
              messagesPush(errors, `${job.shotId} 尾帧上传参考图库失败：${assetError}`);
            }

            const entry: TailFrameCacheEntry = {
              lineage: job.lineage,
              sourceTaskId: job.taskId,
              sourceShotId: job.shotId,
              relativePath: tail.relativePath,
              digest: tail.digest,
              extractedAt: Date.now(),
              offsetSeconds: tail.offsetSeconds,
              videoRelativePath: tail.videoRelativePath,
              nextShotId: nextShot.id,
              uploadedUrl,
              referenceAssetTaskId,
              referenceAssetName: uploadedUrl ? assetName : undefined
            };
            await ctx.repository.putTailFrame(entry);
            extractedTails.push(entry);
            job.downloadedPath = tail.relativePath;
            // A separately archived version has its own verified destination.
            job.videoLocalPath ??= tail.videoRelativePath;
            job.tailFrameAssetUrl = uploadedUrl;
            job.tailFrameAssetName = uploadedUrl ? assetName : undefined;
            job.tailFrameAssetError = assetError;
            job.updatedAt = Date.now();
            await ctx.repository.upsertJob(job);
          } catch (e) {
            messagesPush(
              errors,
              `${job.shotId} 提帧失败（使用插件内置 ffmpeg，已从片尾向前查找可用帧）：${e instanceof Error ? e.message : String(e)}`
            );
          }
        }
      }
    } catch (err) {
      job.syncError = err instanceof Error ? err.message : String(err);
      job.updatedAt = Date.now();
      await ctx.repository.upsertJob(job);
      messagesPush(errors, `${job.shotId} 同步失败：${job.syncError}`);
    }
  }

  return { jobs: allJobs, extractedTails, errors };
}

function messagesPush(arr: string[], msg: string): void {
  arr.push(msg);
}
