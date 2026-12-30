import * as React from 'react';
import type { AssetNamingReport } from '../core/asset-naming.ts';
import type { AssetUploadProgress } from '../lingju/assets.ts';
import type { StudioViewSnapshot } from '../shared/types.ts';

type Invoke = (action: string, args?: Record<string, unknown>) => Promise<unknown>;
type Call = (payload: { action: string; args?: Record<string, unknown> }) => Promise<unknown>;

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
  call: Call;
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
  call,
  view,
  script,
  historical,
  setError,
  setMessage,
  onApplied
}: UseAssetNamingOptions) {
  const [namingReport, setNamingReport] = React.useState<AssetNamingReport | null>(null);
  const [namingResult, setNamingResult] = React.useState<RenameUploadResult | null>(null);
  const [namingProgress, setNamingProgress] = React.useState<AssetUploadProgress | null>(null);
  const progressTimer = React.useRef<number | null>(null);
  const stopProgressPolling = React.useCallback(() => {
    if (progressTimer.current !== null) {
      window.clearInterval(progressTimer.current);
      progressTimer.current = null;
    }
  }, []);
  const pollProgress = React.useCallback(
    async (workspaceRoot: string) => {
      try {
        const next = await call({ action: 'asset_upload_progress', args: { workspaceDir: workspaceRoot } });
        setNamingProgress(next as AssetUploadProgress);
      } catch {
        /* transient poll error: the next tick retries */
      }
    },
    [call]
  );
  React.useEffect(() => () => stopProgressPolling(), [stopProgressPolling]);
  React.useEffect(() => {
    setNamingReport(null);
    setNamingResult(null);
    setNamingProgress(null);
    stopProgressPolling();
  }, [view?.workspaceRoot, view?.selectedProject?.id, script, stopProgressPolling]);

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
    const workspaceRoot = view.workspaceRoot;
    stopProgressPolling();
    void pollProgress(workspaceRoot);
    progressTimer.current = window.setInterval(() => void pollProgress(workspaceRoot), 500);
    let result: RenameUploadResult;
    try {
      result = (await invoke('rename_upload_assets', {
        script: namingReport.scriptName,
        digest: namingReport.digest,
        projectId: view.selectedProject.id
      })) as RenameUploadResult;
    } catch (err) {
      setNamingProgress({
        active: false,
        phase: 'error',
        message: `资产上传失败：${err instanceof Error ? err.message : String(err)}`,
        folderIndex: 0,
        folderCount: 0,
        itemIndex: 0,
        itemTotal: 0,
        uploaded: 0,
        skipped: 0,
        failed: 0
      });
      throw err;
    } finally {
      stopProgressPolling();
    }
    setNamingProgress({
      active: false,
      phase: 'done',
      message: `资产命名上传完成：改名 ${result.renamed}，上传 ${result.uploaded}，跳过 ${result.skipped}，失败 ${result.failed}`,
      folderIndex: 0,
      folderCount: 0,
      itemIndex: 0,
      itemTotal: 0,
      uploaded: result.uploaded,
      skipped: result.skipped,
      failed: result.failed
    });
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
    namingProgress,
    previewAssetNaming,
    applyAssetNaming
  };
}
