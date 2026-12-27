import * as React from 'react';
import type { ProjectPlan, StudioHomeSnapshot, StudioViewSnapshot } from '../shared/types.ts';
import type { Page } from './Director.tsx';
import type { Translate } from './translations.ts';
import { pageAfterSnapshot } from './studio-machine.ts';

type Call = (payload: { action: string; args?: Record<string, unknown> }, signal?: AbortSignal) => Promise<unknown>;

/** Last directory visited per conversation, kept in memory only. Never changes the host workspace. */
const recentRoots = new Map<string, string>();
/** Conversations that already opened a workspace: a brand-new conversation always starts at home. */
const startedSessions = new Set<string>();

export interface UseWorkspaceSessionOptions {
  sessionId: string;
  visible: boolean;
  dirty: boolean;
  call: Call;
  t: Translate;
  panelRef: React.RefObject<HTMLDivElement>;
  setPage: React.Dispatch<React.SetStateAction<Page>>;
  setEditOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIssuesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setReview: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveIdx: React.Dispatch<React.SetStateAction<number>>;
  setDraftText: React.Dispatch<React.SetStateAction<string>>;
  setIssueReport: React.Dispatch<React.SetStateAction<import('../shared/types.ts').IssueReportExport | null>>;
  setAudit: React.Dispatch<React.SetStateAction<string>>;
  setScope: React.Dispatch<React.SetStateAction<'shot' | 'scene' | 'episode' | 'all'>>;
  setFolderInput: React.Dispatch<React.SetStateAction<string>>;
  /** Discard a held quote (called for every mutating action and when the panel is hidden). */
  clearQuote: () => void;
  /** Extra resets when the workspace changes (other hooks' state). */
  resetForWorkspaceChange: (snapshot: StudioViewSnapshot) => void;
  /** Apply the new snapshot to form and production state. */
  applySnapshot: (snapshot: StudioViewSnapshot, changed: boolean) => void;
}

/**
 * Workspace session: view snapshot, invoke/refresh, folder loading and the
 * "refresh when visible" effect. All actions pass through `invoke`, which
 * serialises requests, blocks mutations while edits are unsaved and clears a
 * stale quote before anything can change the plan.
 */
export function useWorkspaceSession({
  sessionId,
  visible,
  dirty,
  call,
  t,
  panelRef,
  setPage,
  setEditOpen,
  setIssuesOpen,
  setReview,
  setActiveIdx,
  setDraftText,
  setIssueReport,
  setAudit,
  setScope,
  setFolderInput,
  clearQuote,
  resetForWorkspaceChange,
  applySnapshot
}: UseWorkspaceSessionOptions) {
  const [view, setView] = React.useState<StudioViewSnapshot | null>(null);
  const [home, setHome] = React.useState<StudioHomeSnapshot | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');
  const workspaceRef = React.useRef<string>('');
  const viewSequence = React.useRef(0);
  const requestInFlight = React.useRef(false);
  const startedRef = React.useRef(startedSessions.has(sessionId));

  const invoke = React.useCallback(
    async (action: string, args: Record<string, unknown> = {}) => {
      if (requestInFlight.current) throw new Error('操作进行中，请稍候');
      const readOnlySync = action === 'sync_report' && !args.downloadVideos;
      if (dirty && !readOnlySync && !['update_direction', 'preview_local_image', 'download_videos'].includes(action)) {
        setError(t('dirty'));
        throw new Error(t('dirty'));
      }
      if (!['preview_local_image', 'download_videos'].includes(action)) clearQuote();
      if (!['preview_local_image', 'view'].includes(action)) setMessage('');
      requestInFlight.current = true;
      setBusy(true);
      setError('');
      try {
        const payloadArgs =
          action === 'pick_folder'
            ? args
            : {
                ...(workspaceRef.current ? { workspaceDir: workspaceRef.current } : {}),
                ...args
              };
        return await call({ action, args: payloadArgs });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        throw err;
      } finally {
        requestInFlight.current = false;
        setBusy(false);
      }
    },
    [call, dirty, t, clearQuote]
  );

  const loadHome = React.useCallback(async () => {
    if (requestInFlight.current) return;
    const sequence = ++viewSequence.current;
    try {
      const snapshot = (await invoke('home')) as StudioHomeSnapshot;
      if (sequence !== viewSequence.current) return;
      setView(null);
      setHome(snapshot);
      workspaceRef.current = '';
    } catch {
      // invoke reports the specific failure
    }
  }, [invoke]);

  const refresh = React.useCallback(
    async (targetPath?: string) => {
      if (requestInFlight.current) return;
      if (!targetPath && !startedRef.current) {
        await loadHome();
        return undefined;
      }
      const sequence = ++viewSequence.current;
      try {
        const snapshot = (await invoke('view', targetPath ? { workspaceDir: targetPath } : {})) as StudioViewSnapshot;
        if (sequence !== viewSequence.current) return;
        startedRef.current = true;
        startedSessions.add(sessionId);
        setHome(null);
        const changed = snapshot.workspaceRoot !== workspaceRef.current;
        if (targetPath && (visible || !recentRoots.has(sessionId))) {
          if (recentRoots.size > 100) recentRoots.delete(recentRoots.keys().next().value!);
          recentRoots.set(sessionId, snapshot.workspaceRoot);
        }
        if (changed) {
          resetForWorkspaceChange(snapshot);
          setEditOpen(false);
          setIssuesOpen(false);
          setReview(false);
          setActiveIdx(0);
          setIssueReport(null);
          setDraftText('');
          setAudit('');
          setScope('shot');
        }
        if (!snapshot.plan?.shots.length) setReview(false);
        setPage((current) => pageAfterSnapshot(current, snapshot.plan?.shots.length ?? 0, changed));
        setView(snapshot);
        workspaceRef.current = snapshot.workspaceRoot;
        setFolderInput(snapshot.workspaceRoot);
        setActiveIdx((i) => Math.min(i, Math.max(0, (snapshot.plan?.shots.length ?? 1) - 1)));
        setDraftText('');
        applySnapshot(snapshot, changed);
        return snapshot;
      } catch {
        return undefined; // invoke reports the specific failure
      }
    },
    [
      invoke,
      loadHome,
      visible,
      sessionId,
      resetForWorkspaceChange,
      applySnapshot,
      setPage,
      setEditOpen,
      setIssuesOpen,
      setReview,
      setActiveIdx,
      setIssueReport,
      setDraftText,
      setAudit,
      setScope,
      setFolderInput
    ]
  );

  const loadWorkspaceFolder = React.useCallback(
    async (targetPath: string) => {
      if (requestInFlight.current || dirty) {
        if (dirty) setError(t('dirty'));
        return;
      }
      const trimmed = targetPath.trim();
      if (!trimmed) {
        setError('请输入工程文件夹路径');
        return;
      }
      const snapshot = await refresh(trimmed);
      if (snapshot) {
        if (snapshot.plan) setPage('board');
        panelRef.current?.scrollTo(0, 0);
        setMessage(snapshot.plan ? '' : `已载入工程文件夹（发现 ${snapshot.scripts.length} 个剧本文件）`);
      }
    },
    [refresh, dirty, t, panelRef, setPage]
  );

  const handlePickFolder = React.useCallback(async () => {
    try {
      const picked = (await invoke('pick_folder')) as { path: string | null };
      if (picked?.path) {
        await loadWorkspaceFolder(picked.path);
      } else {
        setMessage('未选择文件夹（可手动输入路径后点「载入」）');
      }
    } catch {
      // error displayed by invoke
    }
  }, [invoke, loadWorkspaceFolder]);

  React.useEffect(() => {
    if (!visible) {
      clearQuote();
      return;
    }
    if (dirty) {
      setError(t('dirty'));
      return;
    }
    if (!startedSessions.has(sessionId)) {
      startedRef.current = false;
      void loadHome();
      return;
    }
    startedRef.current = true;
    void refresh(recentRoots.get(sessionId));
  }, [sessionId, visible]);

  // A fresh conversation renders the landing page from the workspace-free home snapshot.
  const homeView: StudioViewSnapshot | null = home
    ? {
        planningVersion: 2,
        workspaceRoot: '',
        connection: home.connection,
        scripts: [],
        models: home.models,
        templates: home.templates,
        options: {},
        plan: null,
        jobs: [],
        recent: home.recent,
        restored: home.restored
      }
    : null;
  const displayView = view ?? homeView;
  const plan: ProjectPlan | null = displayView?.plan ?? null;

  return {
    view: displayView,
    setView,
    plan,
    busy,
    message,
    setMessage,
    error,
    setError,
    workspaceRef,
    invoke,
    refresh,
    loadWorkspaceFolder,
    handlePickFolder
  };
}
