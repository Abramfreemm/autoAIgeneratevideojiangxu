import * as React from 'react';
import type { IssueReportExport, ProjectPlan, ShotPlan, StudioViewSnapshot } from '../shared/types.ts';
import { formatEpisodeSelection } from '../shared/episodes.ts';
import { directionDraft, editedDirection } from './production.ts';
import { pageAfterPlanAdopted } from './studio-machine.ts';
import type { Translate } from './translations.ts';
import type { PlanProposal } from './SetupSection.tsx';
import type { Page } from './Director.tsx';

type Invoke = (action: string, args?: Record<string, unknown>) => Promise<unknown>;

export interface UsePlanEditingOptions {
  invoke: Invoke;
  t: Translate;
  view: StudioViewSnapshot | null;
  plan: ProjectPlan | null;
  rows: ShotPlan[];
  activeShot: ShotPlan | undefined;
  dirty: boolean;
  historical: boolean;
  busy: boolean;
  scope: 'shot' | 'scene' | 'episode' | 'all';
  setScope: React.Dispatch<React.SetStateAction<'shot' | 'scene' | 'episode' | 'all'>>;
  script: string;
  mode: 'workbench' | 'flexible';
  templateId: string;
  modelCode: string;
  aspectRatio: string;
  resolution: string;
  maxSeconds: number;
  episodeInput: string;
  allowMissing: boolean;
  outputDirInput: string;
  snippetStrategy: 'episode' | 'dedicated';
  setOutputDirInput: React.Dispatch<React.SetStateAction<string>>;
  clearQuote: () => void;
  resetProduction: () => void;
  setActiveIdx: React.Dispatch<React.SetStateAction<number>>;
  setDirty: React.Dispatch<React.SetStateAction<boolean>>;
  setDraftText: React.Dispatch<React.SetStateAction<string>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setView: React.Dispatch<React.SetStateAction<StudioViewSnapshot | null>>;
  setPage: React.Dispatch<React.SetStateAction<Page>>;
  refresh: () => Promise<StudioViewSnapshot | undefined>;
  panelRef: React.RefObject<HTMLDivElement>;
  setAudit: React.Dispatch<React.SetStateAction<string>>;
  setIssueReport: React.Dispatch<React.SetStateAction<IssueReportExport | null>>;
  fillDraft: (text: string) => boolean;
  directionEl: React.RefObject<HTMLTextAreaElement>;
  prefixEl: React.RefObject<HTMLTextAreaElement>;
  sourceEl: React.RefObject<HTMLTextAreaElement>;
}

/**
 * Plan preview/commit and manual edit actions: build and refresh with preview,
 * reference binding, extra references, direction save, plate and output dir,
 * asset audit and issue report export. Every action that can change the plan
 * goes through preview → explicit confirmation → refresh.
 */
export function usePlanEditing({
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
  clearQuote,
  resetProduction,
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
}: UsePlanEditingOptions) {
  const [proposal, setProposal] = React.useState<PlanProposal>();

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
    resetProduction();
    setActiveIdx(0);
    setDraftText('');
    setMessage(
      `编排完成：共 ${p.shots.length} 段${p.episodeSelection?.length ? `（第 ${formatEpisodeSelection(p.episodeSelection)} 集）` : '（全部集数）'}`
    );
    if (await refresh()) {
      setPage(pageAfterPlanAdopted());
      panelRef.current?.scrollTo(0, 0);
    }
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

  const handleAutoFillBlocked = async () => {
    if (!plan || busy || dirty || historical) return;
    if (
      !window.confirm(
        '自动补齐当前所有可唯一确定的阻塞槽位？\n规则：只补缺图/歧义槽位，默认只扩散到同场次，不覆盖已有手工绑定、锁定槽位和已完成镜头；多候选歧义会跳过。'
      )
    )
      return;
    const result = (await invoke('auto_fill_blocked', { revision: plan.revision })) as {
      filled: string[];
      skipped: number;
    };
    await refresh();
    setMessage(
      `自动补齐阻塞：已补齐 ${result.filled.length} 个槽位${result.skipped ? `，跳过 ${result.skipped} 个（已有绑定、多候选或无法匹配）` : ''}`
    );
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
    const saved = (await invoke('update_direction', {
      revision: plan.revision,
      shotId: activeShot.id,
      direction: directionVal,
      prefix: prefixVal,
      source: sourceVal
    })) as ProjectPlan;
    setDirty(false);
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
    setDraftText('');
    setMessage('已保存提示词修改（原文 / 前缀 / 正文）');
  };

  const handleExportIssueReport = async () => {
    const rep = (await invoke('export_issue_report', {})) as IssueReportExport;
    setIssueReport(rep);
    setMessage(
      `问题清单已导出：${rep.relativeMarkdownPath}（阻塞 ${rep.blockingShots} 段，警告 ${rep.warningShots} 段）`
    );
  };

  const prepareDraft = (all: boolean) => {
    if (!plan || !activeShot || historical || dirty) return;
    const text = directionDraft(plan, all ? rows.map((s) => s.id) : [activeShot.id]);
    clearQuote();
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
    const res = (await invoke('inspect_assets', { online: true })) as {
      projectId: number;
      local: Record<string, number>;
      cloud: Record<string, number>;
      staleCloudCount: number;
      notes: string[];
    };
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
    const snapshot = await refresh();
    if (snapshot) {
      resetProduction();
      setActiveIdx(0);
      setDraftText('');
      setPage(pageAfterPlanAdopted());
      panelRef.current?.scrollTo(0, 0);
    }
  };

  const handleClearCloud = async () => {
    const project = view?.selectedProject ?? plan?.selectedProject;
    if (!project || busy || dirty) return;
    if (
      !window.confirm(
        `将删除灵矩项目 #${project.id} ${project.name} 中的人物、场景、物品和参考图资产，并清空本面板当前工程状态。\n本地剧本、图片和视频文件不会删除。是否继续？`
      )
    )
      return;
    if (!window.confirm('此操作不可恢复。再次确认清理云端资产并重置面板？')) return;
    const result = (await invoke('clear_cloud_project', { projectId: project.id })) as {
      deleted: number;
      byKind: Record<string, number>;
    };
    setProposal(undefined);
    resetProduction();
    setActiveIdx(0);
    setDraftText('');
    await refresh();
    setPage('setup');
    setMessage(`已清理云端资产 ${result.deleted} 项，面板已恢复为等待新项目状态`);
  };

  const clearProposal = React.useCallback(() => setProposal(undefined), []);

  return {
    proposal,
    setProposal,
    proposed,
    clearProposal,
    handleBuild,
    handleRefresh,
    handleClearCloud,
    handleBindRef,
    handleAutoFillBlocked,
    handleExtra,
    handleSaveDirection,
    handleExportIssueReport,
    prepareDraft,
    handlePlate,
    handlePickOutputDir,
    handleUseOutputDir,
    inspect
  };
}
