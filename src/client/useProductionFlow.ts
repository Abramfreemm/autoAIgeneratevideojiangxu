import * as React from 'react';
import type { BatchQuote, ProjectPlan, ShotPlan, StudioViewSnapshot, VideoJobRecord } from '../shared/types.ts';
import type { DownloadReport } from '../lingju/downloads.ts';
import type { Page } from './Director.tsx';
import {
  TAIL_RETRY_LIMIT,
  isAutoRetryableRateLimit,
  pendingJob,
  POLL_INTERVAL_MS,
  productionState,
  selectionFor,
  tailRetryDelayMs
} from './production.ts';
import type { Translate } from './translations.ts';
import type { JobReport } from './VideoJobs.tsx';
import { pageAfterQuote, pageAfterSubmit } from './studio-machine.ts';

export interface AutoProductionState {
  active: boolean;
  paused: boolean;
  finished: boolean;
  phase: string;
  message: string;
  error: string;
  budgetLimit: number;
  spent: number;
  batchLimit: number;
  batchBudgetLimit: number;
  submitted: number;
  failed: number;
}

interface AutoRun {
  running: boolean;
  stopRequested: boolean;
  finished: boolean;
  paused: boolean;
  budgetLimit: number;
  batchLimit: number;
  batchBudgetLimit: number;
  spent: number;
  submitted: number;
  failed: number;
  retries: Map<string, { count: number; nextAt: number }>;
  tailRetries: Map<string, { count: number; nextAt: number }>;
  fatalErrors: string[];
}

const isRateLimitMessage = (message: string) => /频繁|429|too many|rate.?limit|限流/i.test(message);
type Invoke = (action: string, args?: Record<string, unknown>) => Promise<unknown>;
type PollResult = { jobs: VideoJobRecord[]; errors: string[] };

export interface UseProductionFlowOptions {
  invoke: Invoke;
  call: (payload: { action: string; args?: Record<string, unknown> }, signal?: AbortSignal) => Promise<PollResult>;
  t: Translate;
  view: StudioViewSnapshot | null;
  plan: ProjectPlan | null;
  rows: ShotPlan[];
  page: Page;
  review: boolean;
  visible: boolean;
  busy: boolean;
  dirty: boolean;
  historical: boolean;
  configChanged: boolean;
  state: ReturnType<typeof productionState>;
  outputDirInput: string;
  workspaceRef: React.MutableRefObject<string>;
  panelRef: React.RefObject<HTMLDivElement>;
  setView: React.Dispatch<React.SetStateAction<StudioViewSnapshot | null>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  setPage: React.Dispatch<React.SetStateAction<Page>>;
  refresh: () => Promise<StudioViewSnapshot | undefined>;
  setActiveIdx: React.Dispatch<React.SetStateAction<number>>;
  setEditOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setDraftText: React.Dispatch<React.SetStateAction<string>>;
  setScope: React.Dispatch<React.SetStateAction<'shot' | 'scene' | 'episode' | 'all'>>;
}

/**
 * Selection, quoting, submission, background task polling and downloads.
 * A quote is bound to one plan revision and is dropped as soon as settings,
 * edits or the plan change. Every submission needs an explicit click.
 */
export function useProductionFlow({
  invoke,
  call,
  t,
  view,
  plan,
  rows,
  page,
  review,
  visible,
  busy,
  dirty,
  historical,
  configChanged,
  state,
  outputDirInput,
  workspaceRef,
  panelRef,
  setView,
  setError,
  setMessage,
  setPage,
  refresh,
  setActiveIdx,
  setEditOpen,
  setDraftText,
  setScope
}: UseProductionFlowOptions) {
  const [autoCheck, setAutoCheck] = React.useState(true);
  const [autoTail, setAutoTail] = React.useState(true);
  const [autoProduction, setAutoProduction] = React.useState<AutoProductionState>({
    active: false,
    paused: false,
    finished: false,
    phase: 'idle',
    message: '',
    error: '',
    budgetLimit: 0,
    spent: 0,
    batchLimit: 20,
    batchBudgetLimit: 4000,
    submitted: 0,
    failed: 0
  });
  const autoRef = React.useRef<AutoRun | null>(null);
  const latest = React.useRef({
    dirty,
    historical,
    configChanged,
    outputDirInput: outputDirInput,
    projectId: view?.selectedProject?.id
  });
  latest.current = {
    dirty,
    historical,
    configChanged,
    outputDirInput: outputDirInput,
    projectId: view?.selectedProject?.id
  };
  const [pollError, setPollError] = React.useState('');
  const [lastCheck, setLastCheck] = React.useState('');
  const [jobReport, setJobReport] = React.useState<JobReport | null>(null);
  const [checked, setChecked] = React.useState<Set<string>>(new Set());
  const [quote, setQuote] = React.useState<BatchQuote | null>(null);
  const budgetEl = React.useRef<HTMLInputElement>(null);
  const quoteRef = React.useRef<HTMLDivElement>(null);
  const pollInFlight = React.useRef(false);

  const pending = view?.jobs.some(pendingJob);

  const clearQuote = React.useCallback(() => setQuote(null), []);

  /** Reconcile selection with a freshly loaded view; reset task feedback on workspace switch. */
  const syncView = React.useCallback((shots: ShotPlan[], jobs: VideoJobRecord[], changed: boolean) => {
    if (changed) {
      setJobReport(null);
      setPollError('');
      setLastCheck('');
    }
    const eligible = productionState(shots, jobs).eligible;
    setChecked((prev) => (changed ? new Set() : new Set([...prev].filter((id) => eligible.has(id)))));
  }, []);

  /** Clear selection, quote and task feedback (project switch, rebuild). */
  const resetAll = React.useCallback(() => {
    setQuote(null);
    setChecked(new Set());
    setJobReport(null);
    setPollError('');
    setLastCheck('');
  }, []);

  React.useEffect(() => {
    setChecked((prev) =>
      [...prev].every((id) => state.eligible.has(id)) ? prev : new Set([...prev].filter((id) => state.eligible.has(id)))
    );
  }, [state]);

  React.useEffect(() => {
    if (quote && (configChanged || dirty || quote.planRevision !== plan?.revision)) setQuote(null);
  }, [quote, dirty, configChanged, plan?.revision]);

  React.useEffect(() => {
    if (quote) quoteRef.current?.scrollIntoView({ block: 'nearest' });
  }, [quote]);

  // Background polling only refreshes receipts; it never reloads the plan or resets the form.
  React.useEffect(() => {
    if (
      page === 'archive' ||
      review ||
      !autoCheck ||
      autoProduction.active ||
      !visible ||
      !pending ||
      busy ||
      dirty ||
      quote ||
      !plan ||
      !view?.selectedProject ||
      view.connection.status !== 'connected'
    )
      return;
    const root = view.workspaceRoot;
    const projectId = view.selectedProject.id;
    const controller = new AbortController();
    const poll = async () => {
      if (
        pollInFlight.current ||
        document.hidden ||
        !panelRef.current?.getClientRects().length ||
        controller.signal.aborted
      )
        return;
      pollInFlight.current = true;
      try {
        const result = await call(
          { action: 'sync_report', args: { workspaceDir: root, projectId, pollOnly: true } },
          controller.signal
        );
        if (controller.signal.aborted || workspaceRef.current !== root) return;
        setView((old) =>
          old?.workspaceRoot === root && old.selectedProject?.id === projectId ? { ...old, jobs: result.jobs } : old
        );
        setPollError(result.errors.join('；'));
        setLastCheck(new Date().toLocaleTimeString());
      } catch (err) {
        if (!controller.signal.aborted) setPollError(err instanceof Error ? err.message : String(err));
      } finally {
        pollInFlight.current = false;
      }
    };
    const timer = window.setInterval(() => void poll(), POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [
    page,
    review,
    autoCheck,
    autoProduction.active,
    visible,
    pending,
    busy,
    dirty,
    quote,
    plan,
    view?.workspaceRoot,
    view?.selectedProject?.id,
    view?.connection.status,
    call,
    panelRef,
    workspaceRef,
    setView
  ]);

  const changeSelection = (next: Set<string>) => {
    setMessage('');
    setQuote(null);
    setChecked(next);
  };

  const select = (mode: 'trial' | 'all' | 'none') => {
    const next = selectionFor(state.available, mode);
    changeSelection(next);
    if (mode === 'trial' && state.available[0]) {
      setActiveIdx(rows.indexOf(state.available[0]));
      setEditOpen(false);
      setDraftText('');
      setScope('shot');
    }
    setError('');
    if (mode !== 'none' && !next.size) setError(t('noMatch'));
  };

  const handleQuote = async () => {
    if (!plan || !view?.selectedProject || busy || autoRef.current?.running) return;
    const ids = [...checked].filter((id) => state.eligible.has(id));
    if (dirty || historical || configChanged || ids.length !== checked.size) {
      setError(t('quoteStale'));
      return;
    }
    if (ids.length === 0) {
      setError('请先勾选至少一个可用镜头段');
      return;
    }
    const oldVersions = ids.filter((id) => view.jobs.some((j) => j.shotId === id && j.status === 'succeeded'));
    if (
      oldVersions.length &&
      !window.confirm(
        `有 ${oldVersions.length} 段已有历史成片：${oldVersions.slice(0, 8).join('、')}。当前版本不同，重新生成会收费。确认继续核价？`
      )
    )
      return;
    const q = (await invoke('quote_batch', {
      revision: plan.revision,
      shotIds: ids,
      projectId: view.selectedProject.id
    })) as BatchQuote;
    setJobReport(null);
    setQuote(q);
    setPage(pageAfterQuote());
    setMessage(`已获取报价：共 ${q.items.length} 段，合计 ${q.totalPoints} 积分（尚未提交）`);
  };

  const handleSubmit = async () => {
    if (!quote) return;
    if (
      busy ||
      dirty ||
      historical ||
      configChanged ||
      quote.planRevision !== plan?.revision ||
      !quote.items.every((i) => checked.has(i.shotId) && state.eligible.has(i.shotId))
    ) {
      setQuote(null);
      setError(t('quoteStale'));
      return;
    }
    const budget = Number(budgetEl.current?.value);
    try {
      const res = (await invoke('submit_batch', {
        token: quote.token,
        maxBudgetPoints: budget
      })) as { submitted: Array<{ shotId: string; status: string }>; failed: Array<{ shotId: string; error: string }> };
      setQuote(null);
      setChecked(new Set());
      const remaining = Math.max(0, quote.items.length - res.submitted.length - res.failed.length);
      const summary = `已受理 ${res.submitted.length} 段，失败/待核/跳过 ${res.failed.length} 段，未提交 ${remaining} 段`;
      setJobReport({ summary, errors: res.failed.map((i) => `${i.shotId}：${i.error}`) });
      setMessage(summary);
      setPage(pageAfterSubmit(page, res.submitted.length));
      panelRef.current?.scrollTo(0, 0);
      await refresh();
    } catch (err) {
      setQuote(null);
      setChecked(new Set());
      setMessage('');
      await refresh();
      setError(`${err instanceof Error ? err.message : String(err)}。请先核对任务，不要重复提交。`);
    }
  };

  const handleSelectUnlockedNextShots = () => changeSelection(selectionFor(state.next, 'all'));

  const handleSync = async (extract: boolean) => {
    setJobReport(null);
    try {
      const result = (await invoke('sync_report', {
        downloadVideos: extract,
        projectId: view?.selectedProject?.id,
        outputDir: extract ? outputDirInput.trim() || undefined : undefined
      })) as {
        extractedTails: Array<{ uploadedUrl?: string; nextShotId?: string }>;
        jobs: VideoJobRecord[];
        errors: string[];
      };
      const tails = result.extractedTails;
      const snapshot = extract ? await refresh() : undefined;
      if (!extract)
        setView((old) =>
          old && old.workspaceRoot === view?.workspaceRoot && old.selectedProject?.id === view?.selectedProject?.id
            ? { ...old, jobs: result.jobs }
            : old
        );
      const available = productionState(snapshot?.plan?.shots ?? [], result.jobs).eligible;
      const unlocked = tails.filter(
        (r) => r.nextShotId && available.has(r.nextShotId) && !state.eligible.has(r.nextShotId)
      );
      // Auto-select newly unlocked continuation shots so the next batch is ready to quote.
      if (extract && unlocked.length) {
        const unlockedIds = unlocked.map((r) => r.nextShotId!).filter((id) => available.has(id));
        if (unlockedIds.length) setChecked((prev) => new Set([...prev, ...unlockedIds]));
      }
      setPollError('');
      setLastCheck(new Date().toLocaleTimeString());
      const summary = extract
        ? `${t('extracted')} ${tails.length} · ${t('uploaded')} ${tails.filter((r) => r.uploadedUrl).length} · ${t('unlocked')} ${unlocked.length}`
        : t('syncDone');
      setJobReport({ summary, errors: result.errors });
    } catch (err) {
      setJobReport({ summary: t('checkLater'), errors: [String(err)] });
    }
  };

  // Automatic continuation: once a shot succeeds and its successor still waits for
  // the tail frame, run extraction + upload + plan unlock without another click.
  const autoTailAttempted = React.useRef(new Set<string>());
  const autoTailRunning = React.useRef(false);
  const handleSyncRef = React.useRef(handleSync);
  handleSyncRef.current = handleSync;
  React.useEffect(() => {
    if (
      !autoTail ||
      !autoCheck ||
      autoProduction.active ||
      !plan ||
      !view ||
      review ||
      page === 'archive' ||
      !visible ||
      busy ||
      dirty ||
      configChanged ||
      quote ||
      !view.selectedProject ||
      view.connection.status !== 'connected'
    )
      return;
    if (typeof document !== 'undefined' && (document.hidden || !panelRef.current?.getClientRects().length)) return;
    const waiting = (view.jobs ?? []).filter((job) => {
      if (job.status !== 'succeeded' || !job.videoUrl) return false;
      const key = `${job.requestId}:${job.shotId}:${job.lineage}`;
      if (autoTailAttempted.current.has(key)) return false;
      return plan.shots.some(
        (shot) =>
          shot.previousShotId === job.shotId &&
          shot.previousLineage === job.lineage &&
          shot.issues.some((issue) => issue.code === 'WAITING_TAIL_FRAME')
      );
    });
    if (!waiting.length || autoTailRunning.current) return;
    for (const job of waiting) autoTailAttempted.current.add(`${job.requestId}:${job.shotId}:${job.lineage}`);
    autoTailRunning.current = true;
    void handleSyncRef.current(true).finally(() => {
      autoTailRunning.current = false;
    });
  }, [
    autoTail,
    autoCheck,
    autoProduction.active,
    plan,
    view,
    page,
    review,
    visible,
    busy,
    dirty,
    configChanged,
    quote,
    panelRef
  ]);

  const download = async (requestIds: string[]) => {
    setJobReport(null);
    try {
      const result = (await invoke('download_videos', {
        requestIds,
        projectId: view?.selectedProject?.id,
        outputDir: outputDirInput.trim() || undefined
      })) as DownloadReport;
      const paths = new Map(result.items.filter((i) => i.relativePath).map((i) => [i.requestId, i.relativePath]));
      setView((old) =>
        old && old.workspaceRoot === view?.workspaceRoot && old.selectedProject?.id === view?.selectedProject?.id
          ? {
              ...old,
              jobs: old.jobs.map((j) => (paths.has(j.requestId) ? { ...j, videoLocalPath: paths.get(j.requestId) } : j))
            }
          : old
      );
      setJobReport({
        summary: `${t('received')} ${result.downloaded} · ${t('skipped')} ${result.skipped} · ${t('failed')} ${result.failed}`,
        errors: result.items.filter((item) => item.error).map((item) => `${item.shotId}：${item.error}`)
      });
    } catch (err) {
      setJobReport({ summary: t('failed'), errors: [String(err)] });
    }
  };

  const pauseAutoSleep = async (ms: number, run: AutoRun) => {
    const end = Date.now() + ms;
    while (Date.now() < end && run.running && !run.stopRequested) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(500, Math.max(0, end - Date.now()))));
    }
  };

  const invokeAuto = async <T>(action: string, args: Record<string, unknown>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      try {
        return (await invoke(action, args)) as T;
      } catch (err) {
        if (attempt < 30 && /操作进行中|请稍候/.test(err instanceof Error ? err.message : String(err))) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          continue;
        }
        throw err;
      }
    }
  };

  const logAuto = async (type: string, message: string, extra: Record<string, unknown> = {}) => {
    try {
      await invokeAuto('auto_log', { type, message, ...extra });
    } catch {
      /* audit logging never blocks or breaks the production loop */
    }
  };

  const publishAuto = (run: AutoRun, phase: string, message: string, error = '') =>
    setAutoProduction({
      active: run.running && !run.stopRequested && !run.finished,
      paused: run.paused,
      finished: run.finished,
      phase,
      message,
      error,
      budgetLimit: run.budgetLimit,
      spent: run.spent,
      batchLimit: run.batchLimit,
      batchBudgetLimit: run.batchBudgetLimit,
      submitted: run.submitted,
      failed: run.failed
    });

  const autoLoop = async (run: AutoRun) => {
    const finish = async (phase: 'done' | 'paused' | 'error', message: string, error = '') => {
      run.running = false;
      run.stopRequested = false;
      run.finished = phase === 'done';
      run.paused = phase !== 'done';
      publishAuto(run, phase, message, error);
      await logAuto(phase === 'done' ? 'run_done' : phase === 'error' ? 'run_error' : 'run_paused', message, {
        ...(error ? { error } : {}),
        spent: run.spent
      });
      setJobReport({ summary: `全自动制作：${message}`, errors: error ? [error] : [] });
    };

    await logAuto(
      'run_start',
      `${run.submitted > 0 ? '继续' : '开始'}全自动制作：每批 ${run.batchLimit} 段 · 每批积分上限 ${run.batchBudgetLimit} · 总预算 ${run.budgetLimit > 0 ? `${run.budgetLimit} 积分` : '不限'}`,
      { spent: run.spent }
    );
    let snapshot = await refresh();
    for (let guard = 0; guard < 5000; guard++) {
      if (!run.running || run.stopRequested || run.finished) break;
      if (!snapshot) {
        await pauseAutoSleep(1500, run);
        snapshot = await refresh();
        if (!snapshot) continue;
      }
      if (latest.current.dirty || latest.current.historical) {
        await finish('paused', '工程有未保存修改或处于历史版本，已暂停');
        return;
      }
      if (!snapshot.selectedProject) {
        await finish('error', '尚未选择灵矩项目');
        return;
      }
      const plan = snapshot.plan;
      if (!plan) {
        await finish('error', '当前工程没有编排');
        return;
      }
      const projectId = snapshot.selectedProject.id;
      const jobs = snapshot.jobs ?? [];

      const pendingJobs = jobs.filter(pendingJob);
      if (pendingJobs.length) {
        publishAuto(
          run,
          'polling',
          `等待 ${pendingJobs.length} 个任务生成（已提交 ${run.submitted} 段 · 已花费 ${run.spent}${run.budgetLimit ? ` / ${run.budgetLimit}` : ''} 积分）`
        );
        setJobReport({ summary: `全自动制作：等待 ${pendingJobs.length} 个任务生成…`, errors: [] });
        await pauseAutoSleep(8000, run);
        if (!run.running || run.stopRequested) break;
        try {
          await invokeAuto('sync_report', { pollOnly: true, projectId });
        } catch {
          /* transient network error: retry on the next loop */
        }
        snapshot = (await refresh()) ?? snapshot;
        continue;
      }

      const needTail = jobs.filter(
        (job) =>
          job.status === 'succeeded' &&
          job.videoUrl &&
          plan.shots.some(
            (shot) =>
              shot.previousShotId === job.shotId &&
              shot.previousLineage === job.lineage &&
              shot.issues.some((issue) => issue.code === 'WAITING_TAIL_FRAME')
          )
      );
      if (needTail.length) {
        const retryOf = (job: VideoJobRecord) => run.tailRetries.get(job.requestId);
        for (const job of needTail) {
          if ((retryOf(job)?.count ?? 0) >= TAIL_RETRY_LIMIT) {
            const message = `${job.shotId} 自动提取尾帧连续失败，已停止自动续接该段`;
            if (!run.fatalErrors.includes(message)) run.fatalErrors.push(message);
          }
        }
        const pendingTail = needTail.filter((job) => (retryOf(job)?.count ?? 0) < TAIL_RETRY_LIMIT);
        const dueTail = pendingTail.filter((job) => (retryOf(job)?.nextAt ?? 0) <= Date.now());
        if (dueTail.length) {
          publishAuto(run, 'extracting', `正在通过灵矩 CDN 自动提取并上传 ${dueTail.length} 个续接尾帧…`);
          try {
            const res = (await invokeAuto('sync_report', {
              downloadVideos: true,
              projectId,
              outputDir: latest.current.outputDirInput.trim() || undefined
            })) as { extractedTails: Array<{ uploadedUrl?: string; nextShotId?: string }>; errors: string[] };
            snapshot = (await refresh()) ?? snapshot;
            const stillWaiting = (job: VideoJobRecord) =>
              (snapshot?.plan?.shots ?? []).some(
                (shot) =>
                  shot.previousShotId === job.shotId &&
                  shot.previousLineage === job.lineage &&
                  shot.issues.some((issue) => issue.code === 'WAITING_TAIL_FRAME')
              );
            for (const job of dueTail) {
              if (stillWaiting(job)) {
                const count = (retryOf(job)?.count ?? 0) + 1;
                run.tailRetries.set(job.requestId, { count, nextAt: Date.now() + tailRetryDelayMs(count) });
              } else {
                run.tailRetries.delete(job.requestId);
              }
            }
            const uploadedTails = res.extractedTails.filter((r) => r.uploadedUrl).length;
            const unlockedShots = res.extractedTails.filter((r) => r.nextShotId).length;
            await logAuto(
              'tail_extracted',
              `自动提取尾帧 ${res.extractedTails.length} 个，已上传 ${uploadedTails}，新解锁 ${unlockedShots} 段`,
              {
                spent: run.spent,
                ...(res.errors.length ? { error: res.errors.join('；') } : {})
              }
            );
            setJobReport({
              summary: `全自动制作：提取 ${res.extractedTails.length} · 已上传 ${uploadedTails} · 新解锁 ${unlockedShots}`,
              errors: res.errors
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            for (const job of dueTail) {
              const count = (retryOf(job)?.count ?? 0) + 1;
              run.tailRetries.set(job.requestId, { count, nextAt: Date.now() + tailRetryDelayMs(count) });
            }
            await logAuto('tail_extract_error', `自动提取尾帧失败：${message}，稍后自动重试`, {
              shotIds: dueTail.map((job) => job.shotId),
              error: message,
              spent: run.spent
            });
            setJobReport({ summary: '全自动制作：自动提取尾帧失败，稍后自动重试…', errors: [message] });
          }
          continue;
        }
      }

      const prod = productionState(plan.shots, jobs);
      const now = Date.now();
      const unknownJobs = jobs.filter((job) => job.status === 'submission_unknown');
      const unknown = unknownJobs.find((job) => {
        const shot = plan.shots.find((s) => s.id === job.shotId);
        return shot && prod.eligible.has(shot.id);
      });
      if (unknown) {
        // A lost task_id is not final: reconcile with the platform first, then keep
        // the loop alive. Never resubmit a shot that has an unknown receipt.
        publishAuto(run, 'reconciling', `核对待确认任务 ${unknown.shotId}…`);
        await pauseAutoSleep(3000, run);
        if (!run.running || run.stopRequested) break;
        try {
          await invokeAuto('sync_report', { pollOnly: true, projectId });
        } catch {
          /* transient network error: retry on the next loop */
        }
        snapshot = (await refresh()) ?? snapshot;
        const prodAfter = productionState(plan.shots, snapshot.jobs ?? []);
        const stillUnknown = (snapshot.jobs ?? []).some(
          (job) =>
            job.status === 'submission_unknown' &&
            plan.shots.some((s) => s.id === job.shotId && prodAfter.eligible.has(s.id))
        );
        if (stillUnknown) {
          await finish(
            'paused',
            `镜头 ${unknown.shotId} 的提交结果仍待核对，请先在灵矩平台核对或稍后再继续`,
            `待核对：${unknown.shotId}`
          );
          return;
        }
        continue;
      }
      const candidates: string[] = [];
      const retryWait: number[] = [];
      for (const shot of plan.shots) {
        const related = jobs
          .filter((job) => job.shotId === shot.id && job.lineage === shot.lineage)
          .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));
        const last = related[0];
        if (last && (last.status === 'rejected' || last.status === 'failed')) {
          // A platform task failure already ran (and may have spent points).
          // Only a submission-side rate-limit rejection is safe to retry automatically.
          if (isAutoRetryableRateLimit(last)) {
            const retry = run.retries.get(shot.id) ?? { count: 0, nextAt: 0 };
            if (retry.count >= 6) {
              if (!run.fatalErrors.includes(`${shot.id}：请求频繁重试已达上限`))
                run.fatalErrors.push(`${shot.id}：请求频繁重试已达上限`);
              continue;
            }
            if (retry.nextAt > now) {
              retryWait.push(retry.nextAt - now);
              continue;
            }
            if (prod.eligible.has(shot.id)) candidates.push(shot.id);
            continue;
          }
          const reason =
            last.status === 'failed'
              ? `${shot.id}：平台任务执行失败：${last.error ?? '未返回具体原因'}`
              : `${shot.id}：${last.error ?? '平台任务失败'}`;
          if (!run.fatalErrors.includes(reason)) run.fatalErrors.push(reason);
          continue;
        }
        if (!prod.eligible.has(shot.id)) continue;
        const status = prod.statusOf(shot);
        if (status === 'ready' || status === 'warning') candidates.push(shot.id);
      }

      if (!candidates.length) {
        if (retryWait.length) {
          const wait = Math.min(30_000, Math.max(2_000, Math.min(...retryWait)));
          publishAuto(
            run,
            'waiting',
            `平台请求频繁，${Math.ceil(wait / 1000)} 秒后自动重试（已提交 ${run.submitted} 段 · ${run.spent} 积分）`
          );
          await pauseAutoSleep(wait, run);
          snapshot = (await refresh()) ?? snapshot;
          continue;
        }
        const tailWait = needTail
          .map((job) => run.tailRetries.get(job.requestId))
          .filter(
            (retry): retry is { count: number; nextAt: number } => retry !== undefined && retry.count < TAIL_RETRY_LIMIT
          )
          .map((retry) => retry.nextAt - Date.now())
          .filter((ms) => ms >= 0);
        if (tailWait.length) {
          const wait = Math.min(30_000, Math.max(2_000, Math.min(...tailWait)));
          publishAuto(run, 'waiting', `尾帧提取失败，${Math.ceil(wait / 1000)} 秒后自动重试…`);
          await pauseAutoSleep(wait, run);
          snapshot = (await refresh()) ?? snapshot;
          continue;
        }
        const allDone = plan.shots.every((shot) => prod.statusOf(shot) === 'done');
        if (allDone) {
          await finish(
            'done',
            `整份计划 ${plan.shots.length} 段已全部成功（累计提交 ${run.submitted} 段 · ${run.spent} 积分）`
          );
          return;
        }
        const remaining = plan.shots.filter((shot) => prod.statusOf(shot) !== 'done').length;
        await finish(
          'paused',
          `暂无可自动生成的镜头，剩余 ${remaining} 段${run.fatalErrors.length ? `；需人工处理：${run.fatalErrors.slice(0, 5).join('；')}` : '（等待依赖、缺图或阻塞）'}`
        );
        return;
      }

      let batch = candidates.slice(0, run.batchLimit);
      let quote: BatchQuote | null = null;
      while (batch.length > 0) {
        publishAuto(
          run,
          'quoting',
          `核价 ${batch.length} 段：${batch.join('、')}（已提交 ${run.submitted} 段 · ${run.spent}${run.budgetLimit ? ` / ${run.budgetLimit}` : ''} 积分）`
        );
        try {
          quote = (await invokeAuto('quote_batch', {
            revision: plan.revision,
            shotIds: batch,
            projectId
          })) as BatchQuote;
        } catch (err) {
          await finish(
            'paused',
            `核价失败：${err instanceof Error ? err.message : String(err)}`,
            err instanceof Error ? err.message : String(err)
          );
          return;
        }
        if (run.batchBudgetLimit <= 0 || quote.totalPoints <= run.batchBudgetLimit) break;
        const overPoints = quote.totalPoints;
        const dropped = batch[batch.length - 1]!;
        batch = batch.slice(0, -1);
        quote = null;
        await logAuto(
          'batch_trim',
          `本批核价 ${overPoints} 积分超过每批上限 ${run.batchBudgetLimit}，自动移除 ${dropped} 后重算（剩余 ${batch.length} 段）`,
          { shotIds: [dropped], totalPoints: overPoints, spent: run.spent }
        );
      }
      if (run.stopRequested || !run.running) break;
      if (!quote) {
        await finish(
          'paused',
          `单段核价已超过每批积分上限 ${run.batchBudgetLimit} 积分，已暂停；请提高每批积分上限或调整模型/时长`
        );
        return;
      }
      if (run.budgetLimit > 0 && run.spent + quote.totalPoints > run.budgetLimit) {
        await finish(
          'paused',
          `总预算不足已暂停：本批需要 ${quote.totalPoints} 积分，已花费 ${run.spent} / 总预算 ${run.budgetLimit} 积分；提高预算后点「继续全自动制作」`
        );
        return;
      }
      publishAuto(run, 'submitting', `提交 ${batch.length} 段（${quote.totalPoints} 积分）…`);
      setJobReport(null);
      let res: {
        submitted: Array<{ shotId: string; status: string }>;
        failed: Array<{ shotId: string; error: string }>;
      };
      try {
        res = (await invokeAuto('submit_batch', {
          token: quote.token,
          maxBudgetPoints: quote.totalPoints
        })) as typeof res;
      } catch (err) {
        await finish(
          'paused',
          `提交失败：${err instanceof Error ? err.message : String(err)}`,
          err instanceof Error ? err.message : String(err)
        );
        return;
      }
      const submittedIds = new Set(res.submitted.map((item) => item.shotId));
      const charged = quote.items
        .filter((item) => submittedIds.has(item.shotId))
        .reduce((sum, item) => sum + item.costPoints, 0);
      run.submitted += res.submitted.length;
      run.failed += res.failed.length;
      run.spent += charged;
      for (const item of res.failed) {
        if (isRateLimitMessage(item.error)) {
          const retry = run.retries.get(item.shotId) ?? { count: 0, nextAt: 0 };
          retry.count += 1;
          retry.nextAt = Date.now() + Math.min(5 * 60_000, 30_000 * 2 ** Math.min(4, retry.count - 1));
          run.retries.set(item.shotId, retry);
          await logAuto(
            'retry_scheduled',
            `${item.shotId} 请求频繁，已安排 ${Math.round((retry.nextAt - Date.now()) / 1000)} 秒后自动重试`,
            {
              shotIds: [item.shotId],
              spent: run.spent,
              error: item.error
            }
          );
        } else if (!run.fatalErrors.includes(`${item.shotId}：${item.error}`)) {
          run.fatalErrors.push(`${item.shotId}：${item.error}`);
        }
      }
      await logAuto(
        'batch_submitted',
        `自动提交 ${res.submitted.length} 段${res.failed.length ? `，失败/未受理 ${res.failed.length} 段` : ''}（本批 ${charged} 积分，累计 ${run.spent} 积分）`,
        {
          planRevision: plan.revision,
          shotIds: [...submittedIds],
          totalPoints: charged,
          spent: run.spent,
          ...(res.failed.length ? { error: res.failed.map((item) => `${item.shotId}：${item.error}`).join('；') } : {})
        }
      );
      // Clear the batch selection so completed shots never linger as "current selection".
      setChecked(new Set());
      setJobReport({
        summary: `全自动制作：本批已受理 ${res.submitted.length} 段（${charged} 积分）`,
        errors: res.failed.map((item) => `${item.shotId}：${item.error}`)
      });
      snapshot = (await refresh()) ?? snapshot;
    }
    if (run.stopRequested || !run.running) {
      run.running = false;
      run.stopRequested = false;
      run.paused = !run.finished;
      publishAuto(run, 'paused', `已暂停（已提交 ${run.submitted} 段 · ${run.spent} 积分）`);
      await logAuto('run_paused', `已暂停（已提交 ${run.submitted} 段 · ${run.spent} 积分）`, { spent: run.spent });
    }
  };

  const startAutoProduction = (budgetLimit: number, batchLimit: number, batchBudgetLimit: number) => {
    if (autoRef.current?.running) return;
    const budget = Math.floor(Number(budgetLimit));
    if (!Number.isFinite(budget) || budget < 0) {
      setError('总预算上限不能为负数（0 表示不设总额上限）');
      return;
    }
    const batchCap = Math.floor(Number(batchBudgetLimit));
    if (!Number.isFinite(batchCap) || batchCap <= 0) {
      setError('请输入大于 0 的每批积分上限');
      return;
    }
    const batch = Math.max(1, Math.min(50, Math.floor(Number(batchLimit) || 20)));
    let run = autoRef.current;
    if (!run || run.finished) {
      run = {
        running: true,
        stopRequested: false,
        finished: false,
        paused: false,
        budgetLimit: budget,
        batchLimit: batch,
        batchBudgetLimit: batchCap,
        spent: 0,
        submitted: 0,
        failed: 0,
        retries: new Map(),
        tailRetries: new Map(),
        fatalErrors: []
      };
      autoRef.current = run;
    } else {
      run.running = true;
      run.stopRequested = false;
      run.paused = false;
      if (budget > 0) run.budgetLimit = budget;
      run.batchLimit = batch;
      run.batchBudgetLimit = batchCap;
    }
    // Clear stale per-batch selection/quote so finished shots never linger.
    setQuote(null);
    setChecked(new Set());
    publishAuto(
      run,
      'starting',
      `准备开始全自动制作（每批 ${run.batchLimit} 段 · 每批上限 ${run.batchBudgetLimit} 积分 · 总预算 ${run.budgetLimit > 0 ? run.budgetLimit : '不限'}）`
    );
    void autoLoop(run);
  };

  const pauseAutoProduction = () => {
    const run = autoRef.current;
    if (!run?.running) return;
    run.stopRequested = true;
    publishAuto(run, 'pausing', '正在暂停…');
  };

  return {
    autoCheck,
    setAutoCheck,
    autoTail,
    setAutoTail,
    autoProduction,
    startAutoProduction,
    pauseAutoProduction,
    pollError,
    lastCheck,
    jobReport,
    setJobReport,
    checked,
    setChecked,
    quote,
    setQuote,
    budgetEl,
    quoteRef,
    pending,
    clearQuote,
    syncView,
    resetAll,
    changeSelection,
    select,
    handleQuote,
    handleSubmit,
    handleSelectUnlockedNextShots,
    handleSync,
    download
  };
}
