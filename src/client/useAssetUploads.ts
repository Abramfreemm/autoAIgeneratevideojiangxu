import * as React from 'react';
import type { AssetKind, StudioViewSnapshot } from '../shared/types.ts';
import type { AssetUploadReport, SingleAssetUploadResult } from '../lingju/assets.ts';
import type { AssetReportState } from './asset-report.ts';
import type { Translate } from './translations.ts';

type Invoke = (action: string, args?: Record<string, unknown>) => Promise<unknown>;

export interface UseAssetUploadsOptions {
  invoke: Invoke;
  view: StudioViewSnapshot | null;
  historical: boolean;
  t: Translate;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  /** Called after an upload changed the cloud library; never called for a dry-run scan. */
  onUploaded: () => Promise<void> | void;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取本地文件失败'));
    reader.readAsDataURL(file);
  });
}

/**
 * Local asset upload forms and their state. Scanning is free; uploading always
 * requires a matching dry-run scan digest and an explicit confirmation.
 */
export function useAssetUploads({
  invoke,
  view,
  historical,
  t,
  setError,
  setMessage,
  onUploaded
}: UseAssetUploadsOptions) {
  const [assetFolder, setAssetFolder] = React.useState('资产');
  const [assetDefaultKind, setAssetDefaultKind] = React.useState<'character' | 'scene' | 'item' | 'reference'>(
    'reference'
  );
  const [assetReport, setAssetReport] = React.useState<AssetReportState | null>(null);
  const [singleAssetFile, setSingleAssetFile] = React.useState<File | null>(null);
  const [singleAssetName, setSingleAssetName] = React.useState('');
  const [singleAssetKind, setSingleAssetKind] = React.useState<AssetKind>('character');
  const singleFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const reset = React.useCallback((folder: string) => {
    setAssetReport(null);
    setAssetFolder(folder);
    setSingleAssetFile(null);
    setSingleAssetName('');
    if (singleFileInputRef.current) singleFileInputRef.current.value = '';
  }, []);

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
      })) as SingleAssetUploadResult;
      setMessage(
        `已上传补充资产：${res.name}（${res.kind}）${res.verified === false ? '；已提交，暂未在资产列表核对到' : '，已进入项目资产库'}`
      );
      setSingleAssetFile(null);
      setSingleAssetName('');
      if (singleFileInputRef.current) singleFileInputRef.current.value = '';
      await onUploaded();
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
        `将 ${assetReport?.total ?? 0} 张候选图片上传至 #${view?.selectedProject?.id} ${view?.selectedProject?.name}。来源：${assetFolder}。请确认剧名和分类，尤其不能混用国内与海外项目。`
      )
    )
      return;
    if (!dryRun && assetReport) args.expectedScanDigest = assetReport.scanDigest;
    const rep = (await invoke('upload_assets_from_folder', args)) as AssetUploadReport;
    setAssetReport({ ...rep, inputPath: assetFolder, inputKind: assetDefaultKind } as AssetReportState);
    setMessage(
      dryRun
        ? `扫描完成：共 ${rep.total} 张（尚未上传）`
        : `资产上传完成：成功 ${rep.uploaded}，跳过 ${rep.skipped}，失败 ${rep.failed}`
    );
    if (!dryRun && rep.uploaded > 0) {
      await onUploaded();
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

  return {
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
    reset,
    handleUploadSingleAsset,
    handleUploadAssets,
    handlePickAssetFolder
  };
}
