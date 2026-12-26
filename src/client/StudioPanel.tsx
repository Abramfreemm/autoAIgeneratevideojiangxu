import * as React from 'react';
import type { ShotPlan, StudioViewSnapshot, VideoJobRecord, IssueReportExport } from '../shared/types.ts';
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
import { useWorkspaceSession } from './useWorkspaceSession.ts';
import { navigatePanel } from './studio-machine.ts';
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
  const [activeIdx, setActiveIdx] = React.useState(0);
  const [folderInput, setFolderInput] = React.useState('');
  const [issueReport, setIssueReport] = React.useState<IssueReportExport | null>(null);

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
  const {
    view,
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
  } = session;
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
