import * as React from 'react';
import type { AssetNamingReport } from '../core/asset-naming.ts';
import type { StudioViewSnapshot } from '../shared/types.ts';

type Invoke = (action: string, args?: Record<string, unknown>) => Promise<unknown>;

export interface RenameUploadResult {
  report: AssetNamingReport;
  renamed: number;
  logPath: string;
  uploads: Array<{ folder: string; total: number; uploaded: number; skipped: number; failed: number }>;
  warnings: string[];
  uploaded: number;
  skipped: number;
  failed: number;
}

export interface UseAssetNamingOptions {
  invoke: Invoke;
  view: StudioViewSnapshot | null;
  script: string;
  historical: boolean;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  onApplied: () => Promise<void> | void;
}

/** Preview and apply the script-driven asset naming rules, then upload the folders. */
export function useAssetNaming({
  invoke,
  view,
  script,
  historical,
  setError,
  setMessage,
  onApplied
}: UseAssetNamingOptions) {
  const [namingReport, setNamingReport] = React.useState<AssetNamingReport | null>(null);
  const [namingResult, setNamingResult] = React.useState<RenameUploadResult | null>(null);
  React.useEffect(() => {
    setNamingReport(null);
    setNamingResult(null);
  }, [view?.workspaceRoot, script]);

  const previewAssetNaming = async () => {
    if (!view?.workspaceRoot) {
      setError('请先选择工程文件夹');
      return;
    }
    if (!script) {
      setError('请先选择工程根目录中的剧本');
      return;
    }
    setNamingResult(null);
    const report = (await invoke('preview_asset_naming', { script })) as AssetNamingReport;
    setNamingReport(report);
    setMessage(
      `资产命名扫描完成：共 ${report.total} 张，待改名 ${report.rename}，已符合 ${report.unchanged}，跳过 ${report.skipped}，冲突 ${report.conflicts}`
    );
  };

  const applyAssetNaming = async () => {
    if (!namingReport) {
      setError('请先扫描命名方案');
      return;
    }
    if (!view?.selectedProject) {
      setError('请先在上方项目列表中选择目标灵矩项目');
      return;
    }
    if (historical) {
      setError('当前是历史版本，不能改名上传');
      return;
    }
    if (
      !window.confirm(
        `将按剧本改名 ${namingReport.rename} 张图片，并上传 ${namingReport.total} 张到 #${view.selectedProject.id} ${view.selectedProject.name}。\n原名与新名会写入匠序/资产命名对照 CSV。是否继续？`
      )
    )
      return;
    const result = (await invoke('rename_upload_assets', {
      script: namingReport.scriptName,
      digest: namingReport.digest,
      projectId: view.selectedProject.id
    })) as RenameUploadResult;
    setNamingReport(null);
    setNamingResult(result);
    setMessage(
      `资产命名完成：改名 ${result.renamed}，上传 ${result.uploaded}，跳过 ${result.skipped}，失败 ${result.failed}；对照表 ${result.logPath}`
    );
    await onApplied();
  };

  return {
    namingReport,
    namingResult,
    previewAssetNaming,
    applyAssetNaming
  };
}
