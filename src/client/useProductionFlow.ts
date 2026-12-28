import * as React from 'react';
import type { BatchQuote, ProjectPlan, ShotPlan, StudioViewSnapshot, VideoJobRecord } from '../shared/types.ts';
import type { DownloadReport } from '../lingju/downloads.ts';
import type { Page } from './Director.tsx';
import { pendingJob, POLL_INTERVAL_MS, productionState, selectionFor } from './production.ts';
import type { Translate } from './translations.ts';
import type { JobReport } from './VideoJobs.tsx';
import { pageAfterQuote, pageAfterSubmit } from './studio-machine.ts';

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
    if (!plan || !view?.selectedProject || busy) return;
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
      !plan ||
      !view ||
      review ||
      page === 'archive' ||
      !visible ||
      busy ||
      dirty ||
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
  }, [autoTail, autoCheck, plan, view, page, review, visible, busy, dirty, quote, panelRef]);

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

  return {
    autoCheck,
    setAutoCheck,
    autoTail,
    setAutoTail,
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
