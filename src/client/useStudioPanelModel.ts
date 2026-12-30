import * as React from 'react';
import type { ShotPlan, StudioViewSnapshot, VideoJobRecord } from '../shared/types.ts';
import type { Page } from './Director.tsx';
import type { Translate } from './translations.ts';
import { formatEpisodeSelection } from '../shared/episodes.ts';
import { productionState } from './production.ts';
import { usePanelState } from './usePanelState.ts';
import { usePlanForm } from './usePlanForm.ts';
import { useWorkspaceSession } from './useWorkspaceSession.ts';
import { useAssetUploads } from './useAssetUploads.ts';
import { useAssetNaming } from './useAssetNaming.ts';
import { useProductionFlow } from './useProductionFlow.ts';
import { useImagePreview } from './useImagePreview.ts';
import { useProjectBinding } from './useProjectBinding.ts';
import { usePlanEditing } from './usePlanEditing.ts';
import { usePanelNavigation } from './usePanelNavigation.ts';
import { useArchiveBrowser } from './useArchiveBrowser.ts';

const h = React.createElement;

export interface StudioPanelModelInput {
  sessionId: string;
  call: (payload: { action: string; args?: Record<string, unknown> }, signal?: AbortSignal) => Promise<unknown>;
  fillDraft: (text: string) => boolean;
  t: Translate;
  visible: boolean;
  lang: 'zh' | 'en';
  globalPanel: boolean;
  returnChat?: () => void;
}

/**
 * Wiring for the studio panel: owns every stateful hook, derives the values
 * the view needs and exposes the actions. The view renders; this hook decides
 * nothing about layout.
 */
export function useStudioPanelModel(input: StudioPanelModelInput) {
  const { sessionId, call, fillDraft, t, visible, lang, globalPanel, returnChat } = input;
  const panelState = usePanelState();
  const {
    setEditOpen,
    setIssuesOpen,
    page,
    setPage,
    review,
    setReview,
    scope,
    setScope,
    setAudit,
    editorRef,
    shotNavigation,
    revealShot,
    setDraftText,
    dirty,
    setDirty,
    directionEl,
    prefixEl,
    sourceEl,
    panelRef,
    activeIdx,
    setActiveIdx,
    setFolderInput,
    setIssueReport
  } = panelState;

  const assetResetRef = React.useRef<(folder: string) => void>(() => {});
  const imagePreviewRef = React.useRef<ReturnType<typeof useImagePreview> | null>(null);
  const projectBindingRef = React.useRef<ReturnType<typeof useProjectBinding> | null>(null);
  const planEditingRef = React.useRef<ReturnType<typeof usePlanEditing> | null>(null);

  const prodRef = React.useRef<{
    clearQuote(): void;
    syncView(shots: ShotPlan[], jobs: VideoJobRecord[], changed: boolean): void;
    resetAll(): void;
  } | null>(null);

  const formRef = React.useRef<ReturnType<typeof usePlanForm> | null>(null);

  const planForm = usePlanForm();
  formRef.current = planForm;
  const {
    script,
    setScript,
    mode,
    templateId,
    modelCode,
    aspectRatio,
    resolution,
    maxSeconds,
    episodeInput,
    outputDirInput,
    setOutputDirInput,
    snippetStrategy,
    allowMissing
  } = planForm;

  const clearQuote = React.useCallback(() => prodRef.current?.clearQuote(), []);
  const resetForWorkspaceChange = React.useCallback((snapshot: StudioViewSnapshot) => {
    planEditingRef.current?.clearProposal();
    projectBindingRef.current?.reset();
    assetResetRef.current(snapshot.plan ? snapshot.workspaceRoot : '资产');
    imagePreviewRef.current?.cancelPreview();
  }, []);
  const applySnapshot = React.useCallback((snapshot: StudioViewSnapshot, changed: boolean) => {
    formRef.current?.applySnapshot(snapshot, changed);
    prodRef.current?.syncView(snapshot.plan?.shots ?? [], snapshot.jobs, changed);
  }, []);
  const session = useWorkspaceSession({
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
  });
  const { view, setView, plan, busy, setMessage, setError, workspaceRef, invoke, refresh } = session;
  const historical = Boolean(
    plan &&
    view?.restored?.some(
      (item) =>
        item.path.toLowerCase() === view.workspaceRoot.toLowerCase() &&
        item.projectId === plan.selectedProject?.id &&
        !(
          view.options.catalogReview?.ownerScope === plan.ownerScope &&
          view.options.catalogReview?.scriptDigest === plan.sourceDigest &&
          view.options.catalogReview?.originalRevision === item.restoredRevision
        )
    )
  );
  const assetUploads = useAssetUploads({
    invoke,
    view,
    historical,
    t,
    setError,
    setMessage,
    onUploaded: async () => {
      if (!view?.plan) {
        await refresh();
        return;
      }
      planEditingRef.current?.clearProposal();
      setMessage((old) => old + ' · 本地编排未改变。到「工程与编排」点「预览图库刷新与重排」查看并采用新图。');
      panelRef.current?.scrollTo(0, 0);
    }
  });
  assetResetRef.current = assetUploads.reset;
  const { setAssetReport } = assetUploads;
  const assetNaming = useAssetNaming({
    invoke,
    call: call as unknown as Parameters<typeof useAssetNaming>[0]['call'],
    view,
    script,
    historical,
    setError,
    setMessage,
    onApplied: async () => {
      await refresh();
      if (view?.plan) setMessage((old) => `${old} · 资产已改名并上传；请重新生成分镜与站位以使用新资产名称。`);
    }
  });

  const rows = plan?.shots ?? [];
  const activeShot: ShotPlan | undefined = rows[Math.min(activeIdx, Math.max(0, rows.length - 1))];
  const currentTemplate = view?.templates.find((t) => t.id === templateId);

  const state = React.useMemo(() => productionState(rows, view?.jobs ?? []), [rows, view?.jobs]);
  const configChanged = Boolean(
    plan &&
    view &&
    (script !== plan.scriptName ||
      mode !== plan.mode ||
      templateId !== plan.templateId ||
      (currentTemplate?.version ?? undefined) !== (plan.templateVersion ?? 3) ||
      modelCode !== (view.options.modelCode ?? '') ||
      aspectRatio !== view.options.aspectRatio ||
      resolution !== view.options.resolution ||
      maxSeconds !== view.options.maxSeconds ||
      allowMissing !== Boolean(view.options.allowMissingAssets) ||
      snippetStrategy !== (view.options.snippetStrategy ?? 'episode') ||
      episodeInput.trim() !== formatEpisodeSelection(view.options.episodeSelection))
  );
  const production = useProductionFlow({
    invoke,
    call: call as unknown as Parameters<typeof useProductionFlow>[0]['call'],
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
  });
  prodRef.current = production;
  const imagePreview = useImagePreview({
    call,
    t,
    visible,
    workspaceRef,
    setError,
    resetKey: {
      sessionId,
      workspaceRoot: view?.workspaceRoot,
      planRevision: plan?.revision,
      page,
      review,
      activeShotId: activeShot?.id
    }
  });
  imagePreviewRef.current = imagePreview;
  const projectBinding = useProjectBinding({
    invoke,
    t,
    plan,
    clearQuote: production.clearQuote,
    resetProduction: production.resetAll,
    setAudit,
    setScope,
    setAssetReport,
    setDraftText,
    setMessage,
    refresh
  });
  projectBindingRef.current = projectBinding;
  const hasPlate = activeShot?.references.some((r) => r.kind === 'blocking_plate');
  React.useLayoutEffect(() => {
    if (!shotNavigation || !visible || page !== 'board') return;
    const viewport = panelRef.current,
      heading = editorRef.current;
    if (!viewport || !heading) return;
    const box = viewport.getBoundingClientRect(),
      label = heading.getBoundingClientRect();
    // Keep the shot heading at rest on adjacent cuts. Only bring it back when it left the panel.
    if (label.top < box.top || label.bottom > box.bottom) viewport.scrollTop += label.top - box.top - 12;
  }, [shotNavigation, visible, page]);
  const runAction = (task: Promise<unknown>) => {
    void task.catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };

  const planEditing = usePlanEditing({
    invoke,
    t,
    view,
    plan,
    rows,
    activeShot,
    dirty,
    historical,
    busy,
    scope,
    setScope,
    script,
    mode,
    templateId,
    modelCode,
    aspectRatio,
    resolution,
    maxSeconds,
    episodeInput,
    allowMissing,
    outputDirInput,
    snippetStrategy,
    setOutputDirInput,
    clearQuote: production.clearQuote,
    resetProduction: production.resetAll,
    setActiveIdx,
    setDirty,
    setDraftText,
    setMessage,
    setError,
    setView,
    setPage,
    refresh,
    panelRef,
    setAudit,
    setIssueReport,
    fillDraft,
    directionEl,
    prefixEl,
    sourceEl
  });
  planEditingRef.current = planEditing;

  const { go, chooseShot, markDirty, toggleReview } = usePanelNavigation({
    page,
    setPage,
    dirty,
    hasQuote: Boolean(production.quote),
    hasProposal: Boolean(planEditing.proposal),
    busy,
    rows,
    t,
    setError,
    setMessage,
    setEditOpen,
    setDirty,
    setReview,
    setActiveIdx,
    setDraftText,
    setScope,
    revealShot,
    cancelPreview: () => imagePreviewRef.current?.cancelPreview(),
    clearQuote: production.clearQuote,
    clearProposal: () => planEditingRef.current?.clearProposal(),
    panelRef
  });

  const archiveBrowser = useArchiveBrowser({
    call,
    invoke,
    view,
    lang,
    t,
    busy,
    dirty,
    configChanged,
    refresh,
    setScript,
    go,
    runAction,
    setPage,
    setMessage,
    panelRef
  });

  const connected = view?.connection.status === 'connected';
  const lockedReason = busy
    ? '正在处理中，请稍候…'
    : historical
      ? '当前是历史版本，请切回当前版本后再编辑'
      : dirty
        ? '有未保存的修改，请先保存或放弃后再换图'
        : production.quote
          ? '当前有未提交的核价单，请先提交或取消核价'
          : '';
  // A changed template/settings no longer locks image binding: the binding is
  // still useful, and the user can regenerate the plan afterwards.
  const locked = Boolean(lockedReason);
  const section = (target: Page) => ({
    className: 'jx-section jx-' + target,
    hidden: page !== target,
    'aria-label': t(target)
  });
  const action = (text: string, fn: () => void, disabled = false) =>
    h(
      'button',
      {
        type: 'button',
        className: 'jx-btn',
        disabled: busy || disabled,
        onClick: fn
      },
      text
    );
  return {
    t,
    lang,
    visible,
    globalPanel,
    returnChat,
    call,
    session,
    panelState,
    form: planForm,
    production,
    assets: assetUploads,
    naming: assetNaming,
    planEditing,
    imagePreview,
    projectBinding,
    archiveBrowser,
    view,
    plan,
    rows,
    activeShot,
    currentTemplate,
    state,
    configChanged,
    historical,
    hasPlate,
    locked,
    lockedReason,
    connected,
    section,
    action,
    runAction,
    go,
    chooseShot,
    markDirty,
    toggleReview
  };
}

export type StudioPanelModel = ReturnType<typeof useStudioPanelModel>;
