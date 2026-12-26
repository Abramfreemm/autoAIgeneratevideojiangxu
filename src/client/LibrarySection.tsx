/* @jsxRuntime classic */
import * as React from 'react';
import type { AssetKind, ProjectPlan, ShotPlan, StudioViewSnapshot } from '../shared/types.ts';
import { AssetManager } from './AssetManager.tsx';
import type { Page } from './Director.tsx';
import type { Translate } from './translations.ts';
import type { AssetUploadReport } from '../lingju/assets.ts';

export type AssetReportState = AssetUploadReport & { inputPath?: string; inputKind?: string };

export interface LibrarySectionProps {
  t: Translate;
  lang: 'zh' | 'en';
  view: StudioViewSnapshot;
  plan: ProjectPlan | null;
  activeShot: ShotPlan | undefined;
  busy: boolean;
  dirty: boolean;
  connected: boolean;
  historical: boolean;
  locked: boolean;
  go: (target: Page) => void;
  action: (text: string, fn: () => void, disabled?: boolean) => React.ReactElement;
  section: (page: Page) => { className: string; hidden: boolean; 'aria-label': string };
  runAction: (task: Promise<unknown>) => void;
  chooseShot: (index: number) => boolean;
  showImage: (ref: { localPath?: string; url?: string; label: string; slotKey?: string }) => Promise<void>;
  handleExtra: (refKey: string, remove: boolean) => Promise<unknown>;
  handleUploadSingleAsset: () => Promise<unknown>;
  handleUploadAssets: (dryRun: boolean) => Promise<unknown>;
  handlePickAssetFolder: () => Promise<unknown>;
  assetFolder: string;
  assetReport: AssetReportState | null;
  assetDefaultKind: 'character' | 'scene' | 'item' | 'reference';
  singleAssetFile: File | null;
  singleAssetName: string;
  singleAssetKind: AssetKind;
  singleFileInputRef: React.MutableRefObject<HTMLInputElement | null>;
  setAssetFolder: React.Dispatch<React.SetStateAction<string>>;
  setAssetDefaultKind: React.Dispatch<React.SetStateAction<'character' | 'scene' | 'item' | 'reference'>>;
  setSingleAssetFile: React.Dispatch<React.SetStateAction<File | null>>;
  setSingleAssetName: React.Dispatch<React.SetStateAction<string>>;
  setSingleAssetKind: React.Dispatch<React.SetStateAction<AssetKind>>;
}

const h = React.createElement;

/** Asset manager bindings plus the upload forms. Uploads remain explicit clicks. */
export function LibrarySection(props: LibrarySectionProps) {
  const {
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
  } = props;
  return h(
    'section',
    section('library'),
    !plan &&
      h(
        'div',
        { className: 'jx-note' },
        t('setupFirst'),
        action(t('setup'), () => go('setup'))
      ),
    plan &&
      h(AssetManager, {
        plan,
        activeShot,
        lang,
        disabled: locked,
        canJump: !busy && !dirty,
        onJump: (i: number) => {
          chooseShot(i);
          go('board');
        },
        onPreview: showImage,
        onExtra: (key: string, remove: boolean) => runAction(handleExtra(key, remove))
      }),
    // Upload local asset folder to Lingju project asset management
    connected
      ? h(
          'details',
          { className: 'jx-card jx-upload' },
          h('summary', null, '本地资产上传（文件夹 / 单个补充）'),
          h(
            'div',
            { className: 'jx-muted' },
            '可直接选择项目根文件夹，自动识别 角色图/场景图/物品图/参考图 子文件夹；也支持文件前缀自动归类'
          ),
          h(
            'div',
            { className: 'jx-row jx-field-row jx-query-row' },
            h('input', {
              className: 'jx-input jx-grow',
              placeholder: '本地项目文件夹 / 资产文件夹路径',
              value: assetFolder,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAssetFolder(e.target.value)
            }),
            h(
              'button',
              {
                className: 'jx-btn',
                disabled: busy,
                onClick: () => runAction(handlePickAssetFolder()),
                type: 'button'
              },
              '选择项目/资产文件夹'
            )
          ),
          !view.selectedProject
            ? h('div', { className: 'jx-warn' }, '请先在上方项目列表中点击选择目标项目，再上传资产。')
            : h(
                'div',
                { className: 'jx-muted' },
                `上传目标项目：#${view.selectedProject.id} ${view.selectedProject.name}`
              ),
          h(
            'div',
            { className: 'jx-row jx-field-row jx-path-row' },
            h(
              'label',
              { className: 'jx-grow' },
              '未分类默认归入 ',
              h(
                'select',
                {
                  className: 'jx-select',
                  value: assetDefaultKind,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                    setAssetDefaultKind(e.target.value as 'character' | 'scene' | 'item' | 'reference')
                },
                h('option', { value: 'reference' }, '参考图'),
                h('option', { value: 'character' }, '角色'),
                h('option', { value: 'scene' }, '场景'),
                h('option', { value: 'item' }, '物品')
              )
            ),
            h(
              'button',
              {
                className: 'jx-btn',
                disabled: busy || !assetFolder.trim(),
                onClick: () => runAction(handleUploadAssets(true)),
                type: 'button'
              },
              '扫描预览'
            ),
            h(
              'button',
              {
                className: 'jx-btn jx-btn-primary',
                disabled:
                  busy ||
                  dirty ||
                  historical ||
                  !assetFolder.trim() ||
                  !view.selectedProject ||
                  !assetReport?.dryRun ||
                  !assetReport.total ||
                  assetReport.inputPath !== assetFolder ||
                  assetReport.inputKind !== assetDefaultKind ||
                  assetReport.projectId !== view.selectedProject.id,
                onClick: () => runAction(handleUploadAssets(false)),
                type: 'button'
              },
              '上传到当前项目'
            )
          ),
          h('div', { className: 'jx-muted' }, '—— 单个补充资产（上传后请到工程页预览图库变化）——'),
          h(
            'div',
            { className: 'jx-row' },
            h('input', {
              ref: singleFileInputRef,
              type: 'file',
              accept: 'image/png,image/jpeg,image/webp',
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0] ?? null;
                setSingleAssetFile(file);
                if (file && !singleAssetName.trim()) {
                  setSingleAssetName(file.name.replace(/\.[^.]+$/, ''));
                }
              }
            }),
            h(
              'span',
              { className: 'jx-muted' },
              singleAssetFile ? `已选择：${singleAssetFile.name}` : '点击选择本地图片（PNG / JPEG / WebP）'
            )
          ),
          h(
            'div',
            { className: 'jx-row jx-field-row jx-single-row' },
            h(
              'label',
              null,
              '类别 ',
              h(
                'select',
                {
                  className: 'jx-select',
                  value: singleAssetKind,
                  onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setSingleAssetKind(e.target.value as AssetKind)
                },
                h('option', { value: 'character' }, '角色'),
                h('option', { value: 'scene' }, '场景'),
                h('option', { value: 'item' }, '物品'),
                h('option', { value: 'reference' }, '参考图')
              )
            ),
            h(
              'label',
              { className: 'jx-grow' },
              '资产名称（留空用文件名） ',
              h('input', {
                className: 'jx-input',
                placeholder: '如 格雷（需与剧本角色名一致）',
                value: singleAssetName,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => setSingleAssetName(e.target.value)
              })
            ),
            h(
              'button',
              {
                className: 'jx-btn jx-btn-primary',
                disabled: busy || dirty || historical || !singleAssetFile || !view.selectedProject,
                onClick: () => runAction(handleUploadSingleAsset()),
                type: 'button'
              },
              '上传补充资产'
            )
          ),
          assetReport
            ? h(
                'div',
                null,
                h(
                  'div',
                  { className: 'jx-muted' },
                  `共 ${assetReport.total} 项 · 成功 ${assetReport.uploaded} · 跳过 ${assetReport.skipped} · 失败 ${assetReport.failed}`
                ),
                (assetReport.items ?? [])
                  .slice(0, 12)
                  .map((it) =>
                    h(
                      'div',
                      { key: it.relativePath, className: 'jx-muted' },
                      `${it.status} · ${it.kind} · ${it.name}${it.error ? ' · ' + it.error : ''}`
                    )
                  ),
                (assetReport.warnings ?? []).length > 0
                  ? h('div', { className: 'jx-warn' }, assetReport.warnings.join('；'))
                  : null
              )
            : null
        )
      : null
  );
}
