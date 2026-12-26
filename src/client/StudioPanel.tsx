import * as React from 'react';
import type { ProjectPlan, ShotPlan, StudioViewSnapshot, VideoJobRecord, IssueReportExport } from '../shared/types.ts';
import { STUDIO_CSS } from './styles.ts';
import { ArchivePage } from './ArchivePage.tsx';
import { SetupSection } from './SetupSection.tsx';
import { ProductionSection } from './ProductionSection.tsx';
import { LibrarySection } from './LibrarySection.tsx';
import { useProductionFlow } from './useProductionFlow.ts';
import { usePlanForm } from './usePlanForm.ts';
import { useArchiveBrowser } from './useArchiveBrowser.ts';
import { useImagePreview } from './useImagePreview.ts';
import { useProjectBinding } from './useProjectBinding.ts';
import { usePlanEditing } from './usePlanEditing.ts';
import { navigatePanel, pageAfterSnapshot } from './studio-machine.ts';
import { useAssetUploads } from './useAssetUploads.ts';
import { BoardSection } from './BoardSection.tsx';
import { DeliverySection } from './DeliverySection.tsx';
import { ARCHIVE_CSS } from './archive-styles.ts';
import { formatEpisodeSelection } from '../shared/episodes.ts';
import { Header, Mark, type Page } from './Director.tsx';
import { BOARD_CSS } from './ShotBrowser.tsx';
import { ThumbnailProvider, THUMB_CSS } from './Thumbnails.tsx';
import { LIBRARY_CSS } from './library-styles.ts';
import { DIRECTOR_CSS } from './director-styles.ts';
import { productionState } from './production.ts';
import { PreviewImage } from './PreviewImage.tsx';
import type { Translate } from './translations.ts';

export interface StudioPanelProps {
  sessionId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped host bridge payload; callers cast the result
  call: (payload: { action: string; args?: Record<string, unknown> }, signal?: AbortSignal) => Promise<any>;
  fillDraft: (text: string) => boolean;
  t: Translate;
  visible: boolean;
  lang: 'zh' | 'en';
  globalPanel: boolean;
  returnChat?: () => void;
}

const h = React.createElement;
// Each conversation keeps its own last-viewed directory in memory. Never change the host workspace.
const recentRoots = new Map<string, string>();

export function StudioPanel({
  sessionId,
  call,
  fillDraft,
  t,
  visible,
  lang,
  globalPanel,
  returnChat
}: StudioPanelProps) {
  const [editOpen, setEditOpen] = React.useState(false);
  const [issuesOpen, setIssuesOpen] = React.useState(false);
  const [page, setPage] = React.useState<Page>('setup');
  const [review, setReview] = React.useState(false);
  const [scope, setScope] = React.useState<'shot' | 'scene' | 'episode' | 'all'>('shot');
  const [audit, setAudit] = React.useState('');
  const editorRef = React.useRef<HTMLDivElement>(null);
  const [shotNavigation, revealShot] = React.useReducer((n: number) => n + 1, 0);
  const [draftText, setDraftText] = React.useState('');
  const [dirty, setDirty] = React.useState(false);
  const [resetEdit, setResetEdit] = React.useState(0);
  const directionEl = React.useRef<HTMLTextAreaElement>(null);
  const prefixEl = React.useRef<HTMLTextAreaElement>(null);
  const sourceEl = React.useRef<HTMLTextAreaElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState<StudioViewSnapshot | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');
  const [activeIdx, setActiveIdx] = React.useState(0);
  const [folderInput, setFolderInput] = React.useState('');
  const [issueReport, setIssueReport] = React.useState<IssueReportExport | null>(null);
  const workspaceRef = React.useRef<string>('');
  const viewSequence = React.useRef(0);
  const requestInFlight = React.useRef(false);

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
    setMode,
    templateId,
    setTemplateId,
    modelCode,
    setModelCode,
    aspectRatio,
    setAspectRatio,
    resolution,
    setResolution,
    maxSeconds,
    setMaxSeconds,
    episodeInput,
    setEpisodeInput,
    outputDirInput,
    setOutputDirInput,
    snippetStrategy,
    setSnippetStrategy,
    allowMissing,
    setAllowMissing
  } = planForm;

  const invoke = React.useCallback(
    async (action: string, args: Record<string, unknown> = {}) => {
      if (requestInFlight.current) throw new Error('操作进行中，请稍候');
      const readOnlySync = action === 'sync_report' && !args.downloadVideos;
      if (dirty && !readOnlySync && !['update_direction', 'preview_local_image', 'download_videos'].includes(action)) {
        setError(t('dirty'));
        throw new Error(t('dirty'));
      }
      if (!['preview_local_image', 'download_videos'].includes(action)) prodRef.current?.clearQuote();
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
    [call, dirty, t]
  );

  const refresh = React.useCallback(
    async (targetPath?: string) => {
      if (requestInFlight.current) return;
      const sequence = ++viewSequence.current;
      try {
        const snapshot = (await invoke('view', targetPath ? { workspaceDir: targetPath } : {})) as StudioViewSnapshot;
        if (sequence !== viewSequence.current) return;
        const changed = snapshot.workspaceRoot !== workspaceRef.current;
        if (targetPath && (visible || !recentRoots.has(sessionId))) {
          if (recentRoots.size > 100) recentRoots.delete(recentRoots.keys().next().value!);
          recentRoots.set(sessionId, snapshot.workspaceRoot);
        }
        if (changed) {
          planEditingRef.current?.clearProposal();
          setEditOpen(false);
          setIssuesOpen(false);
          setReview(false);
          setActiveIdx(0);
          projectBindingRef.current?.reset();
          setIssueReport(null);
          setDraftText('');
          assetResetRef.current(snapshot.plan ? snapshot.workspaceRoot : '资产');
          imagePreviewRef.current?.cancelPreview();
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
        formRef.current?.applySnapshot(snapshot, changed);
        prodRef.current?.syncView(snapshot.plan?.shots ?? [], snapshot.jobs, changed);
        return snapshot;
      } catch {
        return undefined; // invoke reports the specific failure
      }
    },
    [invoke, visible, sessionId]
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
    [refresh, dirty, t]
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
      prodRef.current?.clearQuote();
      return;
    }
    if (dirty) {
      setError(t('dirty'));
      return;
    }
    void refresh(recentRoots.get(sessionId));
  }, [sessionId, visible]);

  const plan: ProjectPlan | null = view?.plan ?? null;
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
  const {
    assetFolder,
    setAssetFolder,
    assetDefaultKind,
    setAssetDefaultKind,
    assetReport,
    setAssetReport,
    singleAssetFile,
    setSingleAssetFile,
    singleAssetName,
    setSingleAssetName,
    singleAssetKind,
    setSingleAssetKind,
    singleFileInputRef,
    handleUploadSingleAsset,
    handleUploadAssets,
    handlePickAssetFolder
  } = assetUploads;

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
  });
  prodRef.current = production;
  const {
    autoCheck,
    setAutoCheck,
    pollError,
    lastCheck,
    jobReport,
    checked,
    setChecked,
    quote,
    setQuote,
    budgetEl,
    quoteRef,
    pending,
    changeSelection,
    select,
    handleQuote,
    handleSubmit,
    handleSelectUnlockedNextShots,
    handleSync,
    download
  } = production;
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
  const { imagePending, preview, showImage } = imagePreview;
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
  const { projects, projectQuery, setProjectQuery, handleQueryProjects, handleSelectProject } = projectBinding;
  const hasPlate = activeShot?.references.some((r) => r.kind === 'blocking_plate');
  const chooseShot = (idx: number) => {
    if (dirty) {
      setEditOpen(true);
      setError(t('switchUnsaved'));
      return false;
    }
    if (busy || idx < 0 || idx >= rows.length) return false;
    imagePreviewRef.current?.cancelPreview();
    setEditOpen(false);
    setActiveIdx(idx);
    setDraftText('');
    setScope('shot');
    revealShot();
    return true;
  };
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
  const {
    proposal,
    proposed,
    setProposal,
    handleBuild,
    handleRefresh,
    handleBindRef,
    handleExtra,
    handleSaveDirection,
    handleExportIssueReport,
    prepareDraft,
    handlePlate,
    handlePickOutputDir,
    handleUseOutputDir,
    inspect
  } = planEditing;

  const go = (target: Page) => {
    const nav = navigatePanel({ page, dirty, hasQuote: Boolean(quote), hasProposal: Boolean(proposal) }, target);
    if (nav.notice === 'dirty') setError(t('dirty'));
    for (const effect of nav.effects) {
      if (effect === 'open-edit') setEditOpen(true);
      else if (effect === 'clear-preview') {
        imagePreviewRef.current?.cancelPreview();
      } else if (effect === 'clear-quote') {
        setError(t('quoteStale'));
        production.clearQuote();
      } else if (effect === 'clear-proposal') planEditingRef.current?.clearProposal();
      else if (effect === 'scroll-top') panelRef.current?.scrollTo(0, 0);
    }
    if (nav.page !== page) setPage(nav.page);
  };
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

  if (!view) {
    return h(
      'div',
      { className: 'jx-root jx-first' },
      h('style', null, STUDIO_CSS + DIRECTOR_CSS),
      h(
        'div',
        { className: 'jx-loading-art' },
        h(Mark),
        h('strong', null, 'JIANGXU'),
        h('p', { role: 'status' }, error || t('loadingStudio')),
        error &&
          h(
            'button',
            { type: 'button', className: 'jx-btn', disabled: busy, onClick: () => void refresh() },
            t('retryLoad')
          ),
        error &&
          h(
            'button',
            { type: 'button', className: 'jx-btn', disabled: busy, onClick: () => void handlePickFolder() },
            t('pickFolder')
          ),
        returnChat && h('button', { className: 'jx-btn', type: 'button', onClick: returnChat }, t('returnChat'))
      )
    );
  }

  const connected = view.connection.status === 'connected';
  const locked = busy || historical || dirty || configChanged || Boolean(quote);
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
  const markDirty = () => {
    setDirty(true);
    production.clearQuote();
    setDraftText('');
    setMessage('');
  };

  return h(
    ThumbnailProvider,
    { workspace: view.workspaceRoot, revision: plan?.revision ?? '', visible, call, lang },
    h(
      'div',
      { className: `jx-root${globalPanel ? ' jx-main' : ''}${review ? ' jx-review' : ''}`, ref: panelRef },
      h('style', null, STUDIO_CSS + THUMB_CSS + BOARD_CSS + DIRECTOR_CSS + LIBRARY_CSS + ARCHIVE_CSS),
      h(Header, {
        view,
        t,
        page,
        go,
        review,
        busy: busy || archiveBrowser.openingEntry,
        dirty,
        returnChat,
        success: state.succeeded.size,
        ready: state.available.length,
        refresh: () => void refresh(),
        setReview: (on: boolean) => {
          production.clearQuote();
          setMessage('');
          setError('');
          setReview(on);
          go('board');
        }
      }),
      imagePending && h('div', { role: 'status', className: 'jx-loading' }, h('span', null, t('imageLoading'))),
      !review && message && h('div', { role: 'status', className: 'jx-note' }, message),
      error && h('div', { role: 'alert', className: 'jx-note jx-warn' }, error),
      !review &&
        historical &&
        page !== 'setup' &&
        page !== 'archive' &&
        h(
          'div',
          { className: 'jx-row jx-note' },
          t('oldCatalog'),
          action(t('setup'), () => go('setup'))
        ),
      !review &&
        configChanged &&
        page !== 'setup' &&
        page !== 'archive' &&
        h(
          'div',
          { className: 'jx-row jx-note' },
          t('configDirty'),
          action(t('setup'), () => go('setup'))
        ),
      !plan &&
        (page === 'board' || page === 'production') &&
        h(
          'div',
          { className: 'jx-card jx-empty' },
          h('strong', null, t('noPlan')),
          t('setupFirst'),
          action(t('setup'), () => go('setup'))
        ),
      page === 'archive' &&
        visible &&
        h(
          'section',
          section('archive'),
          h(ArchivePage, {
            key: archiveBrowser.archiveKey,
            view,
            lang,
            busy: busy || dirty || archiveBrowser.openingEntry,
            request: archiveBrowser.shelfRequest,
            setup: archiveBrowser.setup,
            pick: archiveBrowser.pick,
            open: archiveBrowser.open
          })
        ),
      h(SetupSection, {
        action,
        allowMissing,
        aspectRatio,
        audit,
        busy,
        configChanged,
        connected,
        currentTemplate,
        dirty,
        episodeInput,
        folderInput,
        go,
        handleBuild,
        handlePickFolder,
        handlePickOutputDir,
        handleQueryProjects,
        handleRefresh,
        handleSelectProject,
        handleUseOutputDir,
        historical,
        inspect,
        loadWorkspaceFolder,
        maxSeconds,
        mode,
        modelCode,
        outputDirInput,
        plan,
        projectQuery,
        projects,
        proposed,
        refresh,
        resolution,
        runAction,
        script,
        snippetStrategy,
        templateId,
        view,
        t,
        lang,
        section,
        setAllowMissing,
        setAspectRatio,
        setEpisodeInput,
        setFolderInput,
        setMaxSeconds,
        setMode,
        setModelCode,
        setOutputDirInput,
        setProjectQuery,
        setProposal,
        setResolution,
        setScript,
        setSnippetStrategy,
        setTemplateId
      }),
      h(LibrarySection, {
        section,
        assetDefaultKind,
        t,
        lang,
        view,
        plan,
        activeShot,
        busy,
        dirty,
        connected,
        historical,
        locked,
        go,
        action,
        runAction,
        chooseShot,
        showImage,
        handleExtra,
        handleUploadSingleAsset,
        handleUploadAssets,
        handlePickAssetFolder,
        assetFolder,
        assetReport,
        singleAssetFile,
        singleAssetName,
        singleAssetKind,
        singleFileInputRef,
        setAssetFolder,
        setAssetDefaultKind,
        setSingleAssetFile,
        setSingleAssetName,
        setSingleAssetKind
      }),
      plan &&
        h(BoardSection, {
          t,
          lang,
          plan,
          view,
          rows,
          activeIdx,
          activeShot,
          review,
          busy,
          dirty,
          historical,
          configChanged,
          locked,
          state,
          checked,
          scope,
          setScope,
          editOpen,
          setEditOpen,
          issuesOpen,
          setIssuesOpen,
          resetEdit,
          setResetEdit,
          draftText,
          error,
          hasPlate,
          issueReport,
          editorRef,
          directionEl,
          prefixEl,
          sourceEl,
          action,
          runAction,
          go,
          chooseShot,
          changeSelection,
          markDirty,
          refresh,
          handleBindRef,
          handleExportIssueReport,
          handlePlate,
          handleSaveDirection,
          prepareDraft,
          showImage,
          setDirty,
          setError,
          section
        }),
      h(ProductionSection, {
        t,
        lang,
        visible,
        page,
        review,
        go,
        select,
        checked,
        setChecked,
        quote,
        setQuote,
        jobReport,
        state,
        rows,
        plan,
        view,
        busy,
        dirty,
        historical,
        configChanged,
        connected,
        action,
        runAction,
        handleSelectUnlockedNextShots,
        handleQuote,
        handleSubmit,
        budgetEl,
        quoteRef,
        section
      }),
      h(DeliverySection, {
        visible,
        t,
        lang,
        action,
        go,
        plan,
        rows,
        busy,
        dirty,
        historical,
        connected,
        pending,
        quote,
        autoCheck,
        setAutoCheck,
        jobReport,
        pollError,
        lastCheck,
        outputDirInput,
        state,
        view,
        changeSelection,
        chooseShot,
        handleSync,
        download,
        section
      }),
      preview && h(PreviewImage, { ...preview, close: () => imagePreviewRef.current?.cancelPreview(), t })
    )
  );
}
