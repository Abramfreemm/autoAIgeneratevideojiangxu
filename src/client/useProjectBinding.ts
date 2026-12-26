import * as React from 'react';
import type { LingjuProjectSummary, ProjectPlan } from '../shared/types.ts';
import type { Translate } from './translations.ts';
import type { AssetReportState } from './asset-report.ts';

type Invoke = (action: string, args?: Record<string, unknown>) => Promise<unknown>;

export interface UseProjectBindingOptions {
  invoke: Invoke;
  t: Translate;
  plan: ProjectPlan | null;
  /** Discard a held quote before switching projects. */
  clearQuote: () => void;
  /** Clear selection, quote and task feedback after switching projects. */
  resetProduction: () => void;
  setAudit: React.Dispatch<React.SetStateAction<string>>;
  setScope: React.Dispatch<React.SetStateAction<'shot' | 'scene' | 'episode' | 'all'>>;
  setAssetReport: React.Dispatch<React.SetStateAction<AssetReportState | null>>;
  setDraftText: React.Dispatch<React.SetStateAction<string>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  refresh: () => Promise<unknown>;
}

/**
 * Search and bind a Lingju manual project. Switching to another project while
 * a plan exists asks for confirmation and requires an explicit replace token;
 * every other state tied to the old project is cleared.
 */
export function useProjectBinding({
  invoke,
  t,
  plan,
  clearQuote,
  resetProduction,
  setAudit,
  setScope,
  setAssetReport,
  setDraftText,
  setMessage,
  refresh
}: UseProjectBindingOptions) {
  const [projects, setProjects] = React.useState<LingjuProjectSummary[]>([]);
  const [projectQuery, setProjectQuery] = React.useState('');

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
    clearQuote();
    await invoke('select_project', { projectId: p.id, ...(replacing ? { replaceRevision: plan.revision } : {}) });
    setAudit('');
    setScope('shot');
    setProjects([]);
    resetProduction();
    setAssetReport(null);
    setDraftText('');
    setMessage(`已绑定项目 #${p.id} ${p.name}`);
    await refresh();
  };

  /** Clear the search result list, e.g. after the workspace changed. */
  const reset = React.useCallback(() => setProjects([]), []);

  return { projects, projectQuery, setProjectQuery, handleQueryProjects, handleSelectProject, reset };
}
