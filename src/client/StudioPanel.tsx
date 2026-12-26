import * as React from 'react';
import type {
  AssetKind,
  BatchQuote,
  LingjuProjectSummary,
  ProjectPlan,
  ShotPlan,
  StudioViewSnapshot
} from '../shared/types.ts';
import { STUDIO_CSS } from './styles.ts';
import { ArchivePage } from './ArchivePage.tsx';
import { PlanCompare } from './PlanCompare.tsx';
import { SetupSection } from './SetupSection.tsx';
import { ProductionSection } from './ProductionSection.tsx';
import { LibrarySection } from './LibrarySection.tsx';
import { ARCHIVE_CSS } from './archive-styles.ts';
import type { ShelfEntry, ShelfPage, ShelfQuery } from '../shared/archive.ts';
import { StageCanvas } from './StageCanvas.tsx';
import { AssetManager } from './AssetManager.tsx';
import { ProductionQueue } from './ProductionQueue.tsx';
import { formatEpisodeSelection } from '../shared/episodes.ts';
import {
  Header,
  ProjectShelf,
  ShotHeading,
  ReferenceWall,
  Notes,
  EpisodeStrip,
  Mark,
  Glyph,
  type Page
} from './Director.tsx';
import { ShotBrowser, BOARD_CSS } from './ShotBrowser.tsx';
import { ThumbnailProvider, THUMB_CSS } from './Thumbnails.tsx';
import { readImageSource } from './thumb-cache.ts';
import { LIBRARY_CSS } from './library-styles.ts';
import { DIRECTOR_CSS } from './director-styles.ts';
import {
  directionDraft,
  editedDirection,
  pendingJob,
  POLL_INTERVAL_MS,
  productionState,
  selectionFor
} from './production.ts';
import { VideoJobs, type JobReport } from './VideoJobs.tsx';
import { PreviewImage } from './PreviewImage.tsx';
import type { Translate } from './translations.ts';

export interface StudioPanelProps {
  sessionId: string;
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

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取本地文件失败'));
    reader.readAsDataURL(file);
  });
}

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
  const [proposal, setProposal] = React.useState<{
    before: string;
    after: ProjectPlan;
    operation: 'build_plan' | 'refresh_assets';
    request: string;
  }>();
  const shelfRequest = React.useCallback(
    async (args: ShelfQuery, signal?: AbortSignal): Promise<ShelfPage> =>
      call({ action: 'archive', args: { ...args } }, signal),
    [call]
  );
  const [openingEntry, setOpeningEntry] = React.useState(false);
  const [imagePending, setImagePending] = React.useState(false);
  const imageRequest = React.useRef<AbortController | null>(null);
  const [scope, setScope] = React.useState<'shot' | 'scene' | 'episode' | 'all'>('shot');
  const [audit, setAudit] = React.useState('');
  const editorRef = React.useRef<HTMLDivElement>(null);
  const [shotNavigation, revealShot] = React.useReducer((n: number) => n + 1, 0);
  const [preview, setPreview] = React.useState<{ src: string; label: string } | null>(null);
  const [draftText, setDraftText] = React.useState('');
  const [autoCheck, setAutoCheck] = React.useState(true);
  const [pollError, setPollError] = React.useState('');
  const [lastCheck, setLastCheck] = React.useState('');
  const [jobReport, setJobReport] = React.useState<JobReport | null>(null);
  const [dirty, setDirty] = React.useState(false);
  const [resetEdit, setResetEdit] = React.useState(0);
  const directionEl = React.useRef<HTMLTextAreaElement>(null);
  const prefixEl = React.useRef<HTMLTextAreaElement>(null);
  const sourceEl = React.useRef<HTMLTextAreaElement>(null);
  const budgetEl = React.useRef<HTMLInputElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const pollInFlight = React.useRef(false);
  const quoteRef = React.useRef<HTMLDivElement>(null);
  const [view, setView] = React.useState<StudioViewSnapshot | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');
  const [activeIdx, setActiveIdx] = React.useState(0);
  const [checked, setChecked] = React.useState<Set<string>>(new Set());
  const [projects, setProjects] = React.useState<LingjuProjectSummary[]>([]);
  const [projectQuery, setProjectQuery] = React.useState('');
  const [quote, setQuote] = React.useState<BatchQuote | null>(null);
  const [script, setScript] = React.useState('');
  const [mode, setMode] = React.useState<'workbench' | 'flexible'>('workbench');
  const [templateId, setTemplateId] = React.useState('');
  const [modelCode, setModelCode] = React.useState('');
  const [aspectRatio, setAspectRatio] = React.useState('9:16');
  const [resolution, setResolution] = React.useState('480p');
  const [maxSeconds, setMaxSeconds] = React.useState(45);
  const [assetFolder, setAssetFolder] = React.useState('资产');
  const [assetDefaultKind, setAssetDefaultKind] = React.useState<'character' | 'scene' | 'item' | 'reference'>(
    'reference'
  );
  const [assetReport, setAssetReport] = React.useState<any>(null);
  const [singleAssetFile, setSingleAssetFile] = React.useState<File | null>(null);
  const [singleAssetName, setSingleAssetName] = React.useState('');
  const [singleAssetKind, setSingleAssetKind] = React.useState<AssetKind>('character');
  const singleFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [folderInput, setFolderInput] = React.useState('');
  const [episodeInput, setEpisodeInput] = React.useState('');
  const [outputDirInput, setOutputDirInput] = React.useState('匠序/成片与尾帧');
  const [snippetStrategy, setSnippetStrategy] = React.useState<'episode' | 'dedicated'>('episode');
  const [allowMissing, setAllowMissing] = React.useState(false);
  const [issueReport, setIssueReport] = React.useState<any>(null);
  const workspaceRef = React.useRef<string>('');
  const viewSequence = React.useRef(0);
  const requestInFlight = React.useRef(false);

  const invoke = React.useCallback(
    async (action: string, args: Record<string, unknown> = {}) => {
      if (requestInFlight.current) throw new Error('操作进行中，请稍候');
      const readOnlySync = action === 'sync_report' && !args.downloadVideos;
      if (dirty && !readOnlySync && !['update_direction', 'preview_local_image', 'download_videos'].includes(action)) {
        setError(t('dirty'));
        throw new Error(t('dirty'));
      }
      if (!['preview_local_image', 'download_videos'].includes(action)) setQuote(null);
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
          setProposal(undefined);
          setEditOpen(false);
          setIssuesOpen(false);
          setReview(false);
          setPage(snapshot.plan?.shots.length ? 'board' : 'setup');
          setActiveIdx(0);
          setProjects([]);
          setJobReport(null);
          setIssueReport(null);
          setDraftText('');
          setAssetReport(null);
          setAssetFolder(snapshot.plan ? snapshot.workspaceRoot : '资产');
          setPreview(null);
          setAudit('');
          setScope('shot');
          setPollError('');
          setLastCheck('');
          setSingleAssetFile(null);
          setSingleAssetName('');
          if (singleFileInputRef.current) singleFileInputRef.current.value = '';
          setScript(snapshot.scripts[0] ?? '');
          setTemplateId(snapshot.templates[0]?.id ?? '');
          setMode('workbench');
          setAspectRatio('9:16');
          setMaxSeconds(45);
          setResolution('480p');
          setModelCode('');
        }
        if (!snapshot.plan?.shots.length) {
          setReview(false);
          setPage((p) => (p === 'archive' && !changed ? p : 'setup'));
        }
        setView(snapshot);
        workspaceRef.current = snapshot.workspaceRoot;
        setFolderInput(snapshot.workspaceRoot);
        setActiveIdx((i) => Math.min(i, Math.max(0, (snapshot.plan?.shots.length ?? 1) - 1)));
        setDraftText('');
        if (snapshot.scripts.length > 0) {
          if (!script || !snapshot.scripts.includes(script)) {
            setScript(snapshot.scripts[0]!);
          }
        } else {
          setScript('');
        }
        if (snapshot.templates.length > 0 && !templateId) {
          setTemplateId(snapshot.templates[0]!.id);
        }
        if (snapshot.options) {
          const o = snapshot.options;
          if (o.mode) setMode(o.mode);
          if (o.templateId) setTemplateId(o.templateId);
          setModelCode(o.modelCode ?? '');
          if (o.aspectRatio) setAspectRatio(o.aspectRatio);
          if (o.resolution) setResolution(o.resolution);
          if (o.maxSeconds) setMaxSeconds(o.maxSeconds);
          if (o.script && snapshot.scripts.includes(o.script)) setScript(o.script);
          setEpisodeInput(formatEpisodeSelection(o.episodeSelection));
          setOutputDirInput(o.outputDir || '匠序/成片与尾帧');
          setSnippetStrategy(o.snippetStrategy === 'dedicated' ? 'dedicated' : 'episode');
          setAllowMissing(Boolean(o.allowMissingAssets));
        }
        const eligible = productionState(snapshot.plan?.shots ?? [], snapshot.jobs).eligible;
        setChecked((prev) => (changed ? new Set() : new Set([...prev].filter((id) => eligible.has(id)))));
        return snapshot;
      } catch {
        return undefined; // invoke reports the specific failure
      }
    },
    [invoke, script, templateId, visible, sessionId]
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
      setQuote(null);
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
  const rows = plan?.shots ?? [];
  const activeShot: ShotPlan | undefined = rows[Math.min(activeIdx, Math.max(0, rows.length - 1))];
  const currentTemplate = view?.templates.find((t) => t.id === templateId);

  const state = React.useMemo(() => productionState(rows, view?.jobs ?? []), [rows, view?.jobs]);
  React.useEffect(() => {
    setChecked((prev) =>
      [...prev].every((id) => state.eligible.has(id)) ? prev : new Set([...prev].filter((id) => state.eligible.has(id)))
    );
  }, [state]);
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
  const pending = view?.jobs.some(pendingJob);
  const hasPlate = activeShot?.references.some((r) => r.kind === 'blocking_plate');
  const changeSelection = (next: Set<string>) => {
    setMessage('');
    setQuote(null);
    setChecked(next);
  };
  const chooseShot = (idx: number) => {
    if (dirty) {
      setEditOpen(true);
      setError(t('switchUnsaved'));
      return false;
    }
    if (busy || idx < 0 || idx >= rows.length) return false;
    imageRequest.current?.abort();
    setImagePending(false);
    setPreview(null);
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
  React.useEffect(() => {
    if (quote && (configChanged || dirty || quote.planRevision !== plan?.revision)) setQuote(null);
  }, [quote, dirty, configChanged, plan?.revision]);
  React.useEffect(() => {
    if (quote) quoteRef.current?.scrollIntoView({ block: 'nearest' });
  }, [quote]);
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
        // Never reload the plan or reset form fields/selection during a background check.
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
    sessionId,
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
    call
  ]);

  const runAction = (task: Promise<unknown>) => {
    void task.catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };

  const buildArgs = {
    script,
    mode,
    templateId,
    episodeSelection: episodeInput.trim(),
    allowMissingAssets: allowMissing,
    outputDir: outputDirInput.trim() || undefined,
    snippetStrategy,
    modelCode,
    aspectRatio,
    resolution,
    maxSeconds
  };
  const requestKey = JSON.stringify(buildArgs);
  const proposed =
    proposal &&
    plan &&
    proposal.before === plan.revision &&
    proposal.request === requestKey &&
    proposal.after.workspaceRoot === plan.workspaceRoot
      ? proposal
      : undefined;
  const handleBuild = async (adopt = false) => {
    if (dirty) {
      setError(t('dirty'));
      return;
    }
    if (view?.planningVersion !== 2) {
      setError('后端尚未更新，已停止编排。请保存工作后重启灵矩助手。');
      return;
    }
    if (adopt && (!proposed || proposed.operation !== 'build_plan')) return;
    const previewOnly = !!plan && !adopt;
    const p = (await invoke('build_plan', {
      ...buildArgs,
      previewOnly,
      expectedRevision: plan?.revision ?? null,
      ...(adopt ? { expectedProposal: proposed!.after.revision } : {})
    })) as ProjectPlan;
    if (plan && previewOnly) {
      setProposal({ operation: 'build_plan', before: plan.revision, after: p, request: requestKey });
      return;
    }
    setProposal(undefined);
    setQuote(null);
    setChecked(new Set());
    setActiveIdx(0);
    setDraftText('');
    setJobReport(null);
    setMessage(
      `编排完成：共 ${p.shots.length} 段${p.episodeSelection?.length ? `（第 ${formatEpisodeSelection(p.episodeSelection)} 集）` : '（全部集数）'}`
    );
    if (await refresh()) {
      setPage('board');
      panelRef.current?.scrollTo(0, 0);
    }
  };

  const handleQueryProjects = async () => {
    const items = (await invoke('list_projects', { name: projectQuery })) as LingjuProjectSummary[];
    setProjects(items);
    setMessage(`找到 ${items.length} 个手动抽项目`);
  };

  const handleSelectProject = async (p: LingjuProjectSummary) => {
    const replacing = plan && plan.selectedProject?.id !== p.id;
    if (
      replacing &&
      !window.confirm(
        `${plan.scriptName} · ${plan.shots.length} ${t('shotTotal')} → #${p.id} ${p.name}\n${t('switchPlan')}`
      )
    )
      return;
    setQuote(null);
    await invoke('select_project', { projectId: p.id, ...(replacing ? { replaceRevision: plan.revision } : {}) });
    setAudit('');
    setScope('shot');
    setProjects([]);
    setJobReport(null);
    setPollError('');
    setLastCheck('');
    setChecked(new Set());
    setAssetReport(null);
    setDraftText('');
    setMessage(`已绑定项目 #${p.id} ${p.name}`);
    await refresh();
  };

  const handleBindRef = async (slotKey: string, refKey: string) => {
    if (!plan || !activeShot) return;
    if (
      scope === 'shot' &&
      view?.options.edits &&
      Object.keys(view.options.edits).length &&
      !window.confirm(`将更改 ${activeShot.id} 的「${slotKey}」并重新编排。已有手工分镜可能需要复核，继续吗？`)
    )
      return;
    if (
      scope !== 'shot' &&
      !window.confirm(
        `确认对${scope === 'scene' ? '当前场次' : scope === 'episode' ? '本集' : '全表'}的同名「${slotKey}」统一换图？场景会排除其他时段。`
      )
    )
      return;
    await invoke('bind_reference', {
      revision: plan.revision,
      shotId: activeShot.id,
      slotKey,
      refKey,
      scope
    });
    await refresh();
    setScope('shot');
  };

  const handleExtra = async (refKey: string, remove: boolean) => {
    if (!plan || !activeShot || dirty || !refKey || busy) return;
    await invoke(remove ? 'remove_extra_reference' : 'add_extra_reference', {
      revision: plan.revision,
      shotId: activeShot.id,
      refKey
    });
    await refresh();
  };

  const handleSaveDirection = async () => {
    if (!plan || !activeShot) return;
    if (!directionEl.current) return;
    const sourceVal = sourceEl.current?.value ?? activeShot.source;
    const prefixVal = prefixEl.current?.value ?? activeShot.prefix;
    const directionVal = editedDirection(activeShot, sourceVal, directionEl.current.value, plan.mode === 'workbench');
    const saved = await invoke('update_direction', {
      revision: plan.revision,
      shotId: activeShot.id,
      direction: directionVal,
      prefix: prefixVal,
      source: sourceVal
    });
    setDirty(false);
    setDraftText('');
    setView((old) =>
      old
        ? {
            ...old,
            plan: saved,
            options: {
              ...old.options,
              edits: {
                ...old.options.edits,
                [activeShot.id]: {
                  baseDigest: activeShot.baseDigest,
                  direction: directionVal,
                  prefix: prefixVal,
                  source: sourceVal
                }
              }
            }
          }
        : old
    );
    setMessage('已保存提示词修改（原文 / 前缀 / 正文）');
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
    setPage('production');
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
      if (res.submitted.length) setPage('delivery');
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

  const handleExportIssueReport = async () => {
    const rep = (await invoke('export_issue_report', {})) as any;
    setIssueReport(rep);
    setMessage(
      `问题清单已导出：${rep.relativeMarkdownPath}（阻塞 ${rep.blockingShots} 段，警告 ${rep.warningShots} 段）`
    );
  };

  const handleSelectUnlockedNextShots = () => changeSelection(selectionFor(state.next, 'all'));
  const handleSync = async (extract: boolean) => {
    setJobReport(null);
    try {
      const result = await invoke('sync_report', {
        downloadVideos: extract,
        projectId: view?.selectedProject?.id,
        outputDir: extract ? outputDirInput.trim() || undefined : undefined
      });
      const tails: Array<{ uploadedUrl?: string; nextShotId?: string }> = result.extractedTails;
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
  const download = async (requestIds: string[]) => {
    setJobReport(null);
    try {
      const result = (await invoke('download_videos', {
        requestIds,
        projectId: view?.selectedProject?.id,
        outputDir: outputDirInput.trim() || undefined
      })) as import('../lingju/downloads.ts').DownloadReport;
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
  React.useEffect(() => {
    setPreview(null);
    setImagePending(false);
    return () => {
      imageRequest.current?.abort();
    };
  }, [sessionId, view?.workspaceRoot, plan?.revision, visible, page, review, activeShot?.id]);
  const showImage = async (ref: { localPath?: string; url?: string; label: string; slotKey?: string }) => {
    const root = workspaceRef.current;
    if (!root || !visible) return;
    imageRequest.current?.abort();
    const controller = new AbortController();
    imageRequest.current = controller;
    setImagePending(true);
    try {
      const src = await readImageSource(ref, root, call, controller.signal);
      if (!controller.signal.aborted && imageRequest.current === controller && root === workspaceRef.current)
        setPreview({ src, label: ref.label || ref.slotKey || t('show') });
    } catch {
      if (!controller.signal.aborted) setError(t('broken'));
    } finally {
      if (imageRequest.current === controller) setImagePending(false);
    }
  };
  const prepareDraft = (all: boolean) => {
    if (!plan || !activeShot || historical || dirty) return;
    const text = directionDraft(plan, all ? rows.map((s) => s.id) : [activeShot.id]);
    setQuote(null);
    setDraftText(text);
    try {
      if (fillDraft(text)) {
        setMessage(t('draftReady'));
        setError('');
        return;
      }
    } catch {
      /* keep manual fallback */
    }
    setMessage('');
    setError(t('draftBusy'));
  };
  const handlePlate = async (action: 'render' | 'remove') => {
    if (!activeShot || !plan || dirty || historical) return;
    if (view?.options.edits && Object.keys(view.options.edits).length && !window.confirm(t('plateConfirm'))) return;
    try {
      await invoke('blocking_plate', { action, shotId: activeShot.id, revision: plan.revision });
      if (await refresh()) setMessage(t('plateDone'));
    } catch {
      /* error shown in panel */
    }
  };

  const handlePickOutputDir = async () => {
    const picked = (await invoke('pick_folder')) as { path: string | null };
    if (!picked?.path) return;
    const root = (view?.workspaceRoot ?? '').replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
    const full = picked.path.replaceAll('\\', '/').replace(/\/+$/, '');
    if (full.toLowerCase() === root) {
      setOutputDirInput('.');
    } else if (root && full.toLowerCase().startsWith(root + '/')) {
      setOutputDirInput(full.slice(root.length + 1));
    } else {
      setError('请选择工程目录内的文件夹作为成片/尾帧存储位置');
    }
  };

  const handleUseOutputDir = async () => {
    const res = (await invoke('ensure_output_dir', {
      dir: outputDirInput.trim() || '匠序/成片与尾帧'
    })) as { relativeDir: string; revision?: string };
    setOutputDirInput(res.relativeDir);
    setProposal(undefined);
    if (res.revision)
      setView((old) =>
        old?.plan
          ? {
              ...old,
              options: { ...old.options, outputDir: res.relativeDir },
              plan: { ...old.plan, revision: res.revision! }
            }
          : old
      );
    setMessage(`已新建/确认成片与尾帧存储文件夹：${res.relativeDir}`);
  };

  const inspect = async () => {
    setAudit('');
    const res = await invoke('inspect_assets', { online: true });
    const counts = (v: Record<string, number>) =>
      `人物 ${v.character} · 场景 ${v.scene} · 物品 ${v.item} · 参考 ${v.reference}`;
    setAudit(
      [
        `#${res.projectId} · 本地：${counts(res.local)}`,
        `云端：${counts(res.cloud)}`,
        `旧图库中已变更或不可见：${res.staleCloudCount} 项。该核对不改编排，不上传。`,
        ...res.notes
      ].join('\n')
    );
  };
  const handleRefresh = async (adopt = false) => {
    if (view?.planningVersion !== 2) {
      setError('后端尚未更新，已停止刷新。请保存工作后重启灵矩助手。');
      return;
    }
    if (!view?.selectedProject || !view?.plan) {
      await refresh();
      return;
    }
    try {
      if (adopt && (!proposed || proposed.operation !== 'refresh_assets')) return;
      const res = (await invoke('refresh_assets', {
        revision: view.plan.revision,
        previewOnly: !adopt,
        acknowledgeRestore: adopt && historical,
        ...(adopt ? { expectedProposal: proposed!.after.revision } : {})
      })) as { cloudAssetCount: number; plan: ProjectPlan };
      if (!adopt) {
        setProposal({ operation: 'refresh_assets', before: view.plan.revision, after: res.plan, request: requestKey });
        return;
      }
      setProposal(undefined);
      setMessage(`已刷新云端资产（${res.cloudAssetCount} 张），镜头表已按最新资产重新编排`);
    } catch {
      return;
    }
    await refresh();
  };

  const refreshAssetsAfterUpload = async () => {
    if (!view?.plan) {
      await refresh();
      return;
    }
    setProposal(undefined);
    setMessage((old) => old + ' · 本地编排未改变。到「工程与编排」点「预览图库刷新与重排」查看并采用新图。');
    panelRef.current?.scrollTo(0, 0);
  };

  const handleUploadSingleAsset = async () => {
    if (!singleAssetFile) {
      setError('请先点击“选择本地图片”选择要上传的 PNG / JPEG / WebP 文件');
      return;
    }
    if (singleAssetFile.size > 25 * 1024 * 1024) {
      setError('图片超过 25MB 上限，请压缩后再上传');
      return;
    }
    if (!view?.selectedProject) {
      setError('请先在上方项目列表中点击选择一个目标项目，再上传补充资产');
      return;
    }
    try {
      if (
        !window.confirm(
          `确认上传「${singleAssetName || singleAssetFile.name}」至 #${view.selectedProject.id} ${view.selectedProject.name}？`
        )
      )
        return;
      const dataUrl = await readFileAsDataUrl(singleAssetFile);
      const res = (await invoke('upload_single_asset_data', {
        fileName: singleAssetFile.name,
        dataBase64: dataUrl,
        kind: singleAssetKind,
        name: singleAssetName.trim() || undefined,
        projectId: view.selectedProject.id
      })) as any;
      setMessage(
        `已上传补充资产：${res.name}（${res.kind}）${res.verified === false ? '；已提交，暂未在资产列表核对到' : '，已进入项目资产库'}`
      );
      setSingleAssetFile(null);
      setSingleAssetName('');
      if (singleFileInputRef.current) singleFileInputRef.current.value = '';
      await refreshAssetsAfterUpload();
    } catch (err) {
      if (err instanceof Error) {
        // invoke already displays RPC errors; file read errors are shown here.
        if (!err.message.includes('上传') && !err.message.includes('读取')) setError(err.message);
      }
    }
  };

  const handleUploadAssets = async (dryRun: boolean) => {
    if (!assetFolder.trim()) {
      setError('请先选择或填写本地资产文件夹路径');
      return;
    }
    if (!dryRun && !view?.selectedProject) {
      setError('请先在上方项目列表中点击选择一个目标项目，再上传资产');
      return;
    }
    const args: Record<string, unknown> = {
      folderPath: assetFolder,
      defaultKind: assetDefaultKind,
      dryRun
    };
    if (view?.selectedProject) args.projectId = view.selectedProject.id;
    if (historical && !dryRun) {
      setError(t('oldCatalog'));
      return;
    }
    if (
      !dryRun &&
      (!assetReport?.dryRun ||
        assetReport.inputPath !== assetFolder ||
        assetReport.inputKind !== assetDefaultKind ||
        assetReport.projectId !== view?.selectedProject?.id)
    ) {
      setError('请针对当前目录、分类及项目先扫描预览。');
      return;
    }
    if (
      !dryRun &&
      !window.confirm(
        `将 ${assetReport.total} 张候选图片上传至 #${view?.selectedProject?.id} ${view?.selectedProject?.name}。来源：${assetFolder}。请确认剧名和分类，尤其不能混用国内与海外项目。`
      )
    )
      return;
    if (!dryRun) args.expectedScanDigest = assetReport.scanDigest;
    const rep = (await invoke('upload_assets_from_folder', args)) as any;
    setAssetReport({ ...rep, inputPath: assetFolder, inputKind: assetDefaultKind });
    setMessage(
      dryRun
        ? `扫描完成：共 ${rep.total} 张（尚未上传）`
        : `资产上传完成：成功 ${rep.uploaded}，跳过 ${rep.skipped}，失败 ${rep.failed}`
    );
    if (!dryRun && rep.uploaded > 0) {
      await refreshAssetsAfterUpload();
    }
  };

  const handlePickAssetFolder = async () => {
    try {
      const picked = (await invoke('pick_folder')) as { path: string | null };
      if (picked?.path) setAssetFolder(picked.path);
    } catch {
      // error displayed by invoke
    }
  };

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
  const go = (target: Page) => {
    if (dirty && target !== 'board') {
      setEditOpen(true);
      setError(t('dirty'));
      return;
    }
    if (page !== target) {
      imageRequest.current?.abort();
      setPreview(null);
      setImagePending(false);
    }
    if (quote && target !== page) {
      setError(t('quoteStale'));
      setQuote(null);
    }
    if (target !== 'setup') setProposal(undefined);
    setPage(target);
    panelRef.current?.scrollTo(0, 0);
  };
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
    setQuote(null);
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
        busy: busy || openingEntry,
        dirty,
        returnChat,
        success: state.succeeded.size,
        ready: state.available.length,
        refresh: () => void refresh(),
        setReview: (on: boolean) => {
          setQuote(null);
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
            key: JSON.stringify([
              view.workspaceRoot,
              view.plan?.revision,
              view.connection.accountKey,
              view.connection.server,
              view.connection.status,
              view.scripts
            ]),
            view,
            lang,
            busy: busy || dirty || openingEntry,
            request: shelfRequest,
            setup: (file: string) => {
              if (view.scripts.includes(file)) setScript(file);
              go('setup');
            },
            pick: () =>
              runAction(
                (async () => {
                  if (
                    configChanged &&
                    !window.confirm(
                      lang === 'zh'
                        ? '更换目录会放弃尚未应用的编排设置，继续吗？'
                        : 'Discard unapplied settings and open a folder?'
                    )
                  )
                    return;
                  const picked = (await invoke('pick_folder')) as { path: string | null };
                  if (!picked?.path) {
                    setMessage('未选择目录。也可从「工程与编排」手动输入路径。');
                    return;
                  }
                  const loaded = await refresh(picked.path);
                  if (loaded) {
                    setPage('archive');
                    setMessage(`已载入目录 · ${loaded.scripts.length} 个可存入的剧本`);
                    panelRef.current?.scrollTo(0, 0);
                  }
                })()
              ),
            open: (entry: ShelfEntry) =>
              runAction(
                (async () => {
                  if (dirty || busy || entry.kind !== 'current') return;
                  if (
                    configChanged &&
                    !window.confirm(
                      lang === 'zh'
                        ? '打开已保存的工程会放弃尚未应用的编排设置，继续吗？'
                        : 'Discard unapplied settings and open this saved project?'
                    )
                  )
                    return;
                  setOpeningEntry(true);
                  try {
                    const latest = await shelfRequest({ action: 'read', kind: 'current', id: entry.id });
                    if (latest.entries[0]?.root !== entry.root) throw Error(t('mismatch'));
                    const snapshot = await refresh(entry.root);
                    if (snapshot) {
                      setPage(snapshot.plan ? 'board' : 'setup');
                      panelRef.current?.scrollTo(0, 0);
                      setMessage(snapshot.plan?.revision === entry.revision ? '' : t('mismatch'));
                    }
                  } finally {
                    setOpeningEntry(false);
                  }
                })()
              )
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
        error,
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
        setAssetReport,
        setSingleAssetFile,
        setSingleAssetName,
        setSingleAssetKind
      }),
      plan &&
        h(
          'section',
          section('board'),
          h(
            'article',
            { className: 'jx-desk' },
            activeShot &&
              h(
                'div',
                { className: 'jx-slate-wrap', ref: editorRef },
                h(ShotHeading, {
                  shot: activeShot,
                  t,
                  dirty,
                  review,
                  disabled: busy || dirty,
                  first: activeIdx === 0,
                  last: activeIdx === rows.length - 1,
                  status: state.statusOf(activeShot),
                  prev: () => chooseShot(activeIdx - 1),
                  next: () => chooseShot(activeIdx + 1)
                })
              ),
            h(
              'div',
              { className: 'jx-booth' },
              h(ShotBrowser, {
                key: plan.workspaceRoot + plan.scriptName,
                catalog: plan.assetsCatalog,
                rows,
                activeIdx,
                checked,
                jobs: view.jobs,
                onPick: chooseShot,
                onOpen: showImage,
                disabled: busy,
                lang
              }),
              activeShot &&
                h(
                  React.Fragment,
                  null,
                  h(ReferenceWall, {
                    key: JSON.stringify([activeShot.id, plan.revision]),
                    shot: activeShot,
                    catalog: plan.assetsCatalog,
                    open: showImage,
                    bind: (slot: string, ref: string) => runAction(handleBindRef(slot, ref)),
                    disabled: locked,
                    review,
                    t,
                    tools: h(
                      'div',
                      { className: 'jx-row jx-tools' },
                      h(
                        'label',
                        { className: 'jx-row' },
                        t('sourceScope'),
                        h(
                          'select',
                          {
                            className: 'jx-select',
                            style: { width: 'auto' },
                            value: scope,
                            disabled: busy || dirty,
                            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                              setScope(e.target.value as typeof scope)
                          },
                          h('option', { value: 'shot' }, t('justShot')),
                          h('option', { value: 'scene' }, t('byScene')),
                          h('option', { value: 'episode' }, t('byEpisode')),
                          h('option', { value: 'all' }, t('allNamed'))
                        )
                      ),
                      action(t('manage'), () => go('library'), dirty)
                    )
                  }),
                  h(Notes, {
                    key: review ? 'review' : 'work',
                    shot: activeShot,
                    t,
                    review,
                    stage: h(
                      'div',
                      { className: 'jx-plot' },
                      h(StageCanvas, { positions: activeShot.positions, colors: plan.colors, lang }),
                      !review &&
                        h(
                          'details',
                          { className: 'jx-plate' },
                          h('summary', null, t('mannequin')),
                          h(
                            'div',
                            { className: 'jx-row' },
                            action(
                              t(hasPlate ? 'renderAgain' : 'plate'),
                              () => runAction(handlePlate('render')),
                              dirty || historical || !Object.keys(activeShot.positions).length || configChanged
                            ),
                            hasPlate &&
                              action(
                                t('removePlate'),
                                () => runAction(handlePlate('remove')),
                                dirty || historical || configChanged
                              ),
                            h('span', { className: 'jx-muted' }, t('plateHint'))
                          )
                        )
                    )
                  })
                )
            ),
            activeShot &&
              h(
                React.Fragment,
                null,
                h(EpisodeStrip, {
                  rows,
                  activeIdx,
                  choose: chooseShot,
                  t,
                  disabled: busy || dirty,
                  success: state.succeeded
                }),
                activeShot.issues.length > 0 &&
                  !review &&
                  h(
                    'details',
                    { className: 'jx-note jx-warn' },
                    h(
                      'summary',
                      null,
                      `${t('check')} · ${activeShot.issues.length}    ${activeShot.issues[0]?.slotKey ?? ''}`
                    ),
                    activeShot.issues.map((issue, i) => h('p', { key: i }, issue.message))
                  ),
                h(
                  'details',
                  {
                    className: 'jx-card jx-edit',
                    hidden: review,
                    open: editOpen,
                    onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => setEditOpen(e.currentTarget.open)
                  },
                  h(
                    'summary',
                    null,
                    h(Glyph, { name: 'script' }),
                    t('editText'),
                    dirty && h('span', { className: 'jx-warn' }, t('autoSaveOff'))
                  ),
                  activeShot.issues.some((i) => i.code === 'EDIT_NEEDS_REVIEW') &&
                    view.options.edits?.[activeShot.id] &&
                    h(
                      'section',
                      { className: 'jx-note jx-warn' },
                      h('strong', null, '旧手工稿仅供比对，未自动套用。请核对下方新稿、图序、人物和时长。'),
                      h('pre', { className: 'jx-pre' }, view.options.edits[activeShot.id]!.direction),
                      h(
                        'div',
                        { className: 'jx-row' },
                        action(
                          '将旧正文放入编辑框',
                          () => {
                            if (directionEl.current) {
                              directionEl.current.value = view.options.edits![activeShot.id]!.direction;
                              markDirty();
                            }
                          },
                          historical || dirty
                        ),
                        action(
                          '确认使用下方新稿',
                          () => {
                            if (window.confirm('确认采纳下方新版正文，并将上一版手工稿保留在历史快照中？'))
                              runAction(handleSaveDirection());
                          },
                          historical || dirty
                        )
                      )
                    ),
                  h(
                    'div',
                    { className: 'jx-row' },
                    action(t('ai'), () => prepareDraft(false), historical || dirty || !activeShot),
                    action(t('aiAll'), () => prepareDraft(true), historical || dirty || !rows.length),
                    action(t('readSaved'), () => void refresh(), dirty)
                  ),
                  draftText &&
                    h(
                      'details',
                      { open: Boolean(error) },
                      h('summary', null, t('draft')),
                      h('textarea', {
                        className: 'jx-textarea',
                        readOnly: true,
                        value: draftText,
                        rows: 6,
                        'aria-label': t('draft'),
                        onFocus: (e: React.FocusEvent<HTMLTextAreaElement>) => e.target.select()
                      })
                    ),
                  h(
                    'details',
                    { className: 'jx-advanced' },
                    h('summary', { className: 'jx-muted' }, '原文与提示词前缀（可编辑并保存）'),
                    h('label', { className: 'jx-muted' }, '原文（剧本片段，可编辑）'),
                    h('textarea', {
                      ref: sourceEl,
                      disabled: busy || historical,
                      onChange: markDirty,
                      'aria-label': '原文',
                      className: 'jx-textarea',
                      rows: 5,
                      defaultValue: activeShot.source,
                      key: `${resetEdit}-${plan.revision}-${activeShot.id}-source`
                    }),
                    h('label', { className: 'jx-muted' }, '提示词前缀（模板/参考图/站位，可编辑）'),
                    h('textarea', {
                      ref: prefixEl,
                      disabled: busy || historical,
                      onChange: markDirty,
                      'aria-label': '提示词前缀',
                      className: 'jx-textarea',
                      rows: 10,
                      defaultValue: activeShot.prefix,
                      key: `${resetEdit}-${plan.revision}-${activeShot.id}-prefix`
                    })
                  ),
                  h('label', { className: 'jx-muted' }, '分镜正文（可编辑）'),
                  h('textarea', {
                    ref: directionEl,
                    disabled: busy || historical,
                    onChange: markDirty,
                    'aria-label': '分镜正文',
                    className: 'jx-textarea',
                    rows: 8,
                    defaultValue: activeShot.direction,
                    key: `${resetEdit}-${plan.revision}-${activeShot.id}-direction`
                  }),
                  h(
                    'div',
                    { className: 'jx-row' },
                    h(
                      'button',
                      {
                        className: 'jx-btn jx-btn-primary',
                        disabled: busy || historical || !dirty,
                        onClick: () => runAction(handleSaveDirection()),
                        type: 'button'
                      },
                      t('editSaved')
                    ),
                    dirty &&
                      action(t('discard'), () => {
                        setDirty(false);
                        setError('');
                        setResetEdit((v) => v + 1);
                      }),
                    h(
                      'span',
                      { className: dirty ? 'jx-warn' : 'jx-muted' },
                      dirty ? t('dirty') : '保存后重新核价，生成时会使用修改后的提示词'
                    )
                  )
                ),
                !review &&
                  h(
                    'div',
                    { className: 'jx-row jx-dock' },
                    h(
                      'label',
                      { className: 'jx-row' },
                      h('input', {
                        type: 'checkbox',
                        checked: checked.has(activeShot.id),
                        disabled: busy || dirty || historical || !state.eligible.has(activeShot.id),
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                          const next = new Set(checked);
                          if (e.target.checked) next.add(activeShot.id);
                          else next.delete(activeShot.id);
                          changeSelection(next);
                        }
                      }),
                      h('strong', null, activeShot.id)
                    ),
                    h('span', { className: 'jx-grow jx-muted' }, `${t('marked')} ${checked.size} / ${rows.length}`),
                    action(t('production') + ' →', () => go('production'), dirty)
                  )
              )
          ),
          !review &&
            h(
              'details',
              {
                className: 'jx-card jx-reports',
                open: issuesOpen,
                onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => setIssuesOpen(e.currentTarget.open)
              },
              h('summary', null, h(Glyph, { name: 'check' }), t('viewIssues')),
              h(
                'button',
                {
                  className: 'jx-btn',
                  disabled: busy,
                  onClick: () => runAction(handleExportIssueReport()),
                  type: 'button'
                },
                '导出问题清单'
              ),
              issueReport
                ? h('div', { className: 'jx-muted' }, `问题清单文件：${issueReport.relativeMarkdownPath}`)
                : null,
              h(
                'details',
                null,
                h('summary', { className: 'jx-muted' }, '读本复核（解析提示与站位术语说明；真正阻塞见问题镜头清单）'),
                h('pre', { className: 'jx-pre' }, plan.blockingReport)
              ),
              rows.some((r) => r.issues.length > 0)
                ? h(
                    'details',
                    null,
                    h(
                      'summary',
                      { className: 'jx-muted jx-blue-text' },
                      `问题镜头清单（${rows.filter((r) => r.issues.length > 0).length} 段）`
                    ),
                    issuesOpen &&
                      rows.map((s, i) =>
                        s.issues.length > 0
                          ? h(
                              'div',
                              { key: s.id, className: 'jx-row' },
                              h(
                                'button',
                                {
                                  className: 'jx-chip jx-chip-blue',
                                  type: 'button',
                                  onClick: () => chooseShot(i)
                                },
                                s.id
                              ),
                              h('span', { className: 'jx-muted' }, s.issues.map((issue) => issue.message).join(' / '))
                            )
                          : null
                      )
                  )
                : null
            )
        ),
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
      h(
        'section',
        section('delivery'),
        !view.jobs.length &&
          h(
            'div',
            { className: 'jx-card jx-empty' },
            t('emptyJobs'),
            action(t('goBoard'), () => go('board'))
          ),
        view.jobs.length > 0
          ? h(VideoJobs, {
              jobs: view.jobs,
              rows,
              lang,
              busy,
              dirty: dirty || historical,
              t,
              retryCount: state.retry.length,
              pollState: t(
                !autoCheck
                  ? 'off'
                  : !pending
                    ? 'idle'
                    : !connected || !plan
                      ? 'offline'
                      : dirty
                        ? 'unsaved'
                        : quote
                          ? 'confirming'
                          : busy || !visible
                            ? 'paused'
                            : 'waiting'
              ),
              onRetry: () => {
                go('board');
                changeSelection(selectionFor(state.retry, 'all'));
                if (state.retry[0]) chooseShot(rows.indexOf(state.retry[0]));
              },
              onSync: handleSync,
              onDownload: download,
              outputDir: outputDirInput || '匠序/成片与尾帧',
              auto: autoCheck,
              setAuto: setAutoCheck,
              report: jobReport,
              pollError,
              lastCheck
            })
          : null
      ),
      preview && h(PreviewImage, { ...preview, close: () => setPreview(null), t })
    )
  );
}
