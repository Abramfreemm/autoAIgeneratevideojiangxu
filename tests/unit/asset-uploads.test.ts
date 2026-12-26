import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { JSDOM } from 'jsdom';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { useAssetUploads } from '../../src/client/useAssetUploads.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { StudioViewSnapshot } from '../../src/shared/types.ts';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
after(() => dom.window.close());
const globals: Record<string, unknown> = {
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  Node: dom.window.Node,
  Event: dom.window.Event,
  File: dom.window.File,
  Blob: dom.window.Blob,
  FileReader: dom.window.FileReader
};
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function fakeView(plan: StudioViewSnapshot['plan'] = null) {
  return {
    workspaceRoot: 'D:/tmp/demo',
    selectedProject: { id: 7, name: '测试项目' },
    plan,
    jobs: [],
    scripts: [],
    templates: [],
    models: [],
    options: {}
  } as unknown as StudioViewSnapshot;
}

test('上传 hook：先扫描、再确认，携带扫描摘要上传，成功后通知父级', async () => {
  const calls: Array<{ action: string; args: Record<string, unknown> }> = [];
  const errors: string[] = [];
  let uploaded = 0;
  let api!: ReturnType<typeof useAssetUploads>;
  const invoke = async (action: string, args: Record<string, unknown> = {}) => {
    calls.push({ action, args });
    if (action === 'upload_assets_from_folder') {
      return args.dryRun
        ? {
            dryRun: true,
            total: 2,
            uploaded: 0,
            skipped: 0,
            failed: 0,
            warnings: [],
            items: [],
            scanDigest: 'dg1',
            projectId: 7
          }
        : {
            dryRun: false,
            total: 2,
            uploaded: 2,
            skipped: 0,
            failed: 0,
            warnings: [],
            items: [],
            scanDigest: 'dg1',
            projectId: 7
          };
    }
    if (action === 'pick_folder') return { path: 'D:/assets' };
    return {};
  };
  function Probe() {
    api = useAssetUploads({
      invoke,
      view: fakeView(),
      historical: false,
      t,
      setError: (v) => errors.push(String(v)),
      setMessage: () => undefined,
      onUploaded: () => {
        uploaded++;
      }
    });
    return null;
  }
  const root = createRoot(dom.window.document.getElementById('root')!);
  await act(async () => {
    root.render(React.createElement(Probe));
  });

  // No scan yet: direct upload is refused and nothing is sent.
  await act(async () => {
    await api.handleUploadAssets(false);
  });
  assert.match(errors.at(-1) ?? '', /先扫描预览/);
  assert.equal(calls.length, 0);

  // Dry-run scan records the report and digest.
  await act(async () => {
    await api.handleUploadAssets(true);
  });
  assert.equal(calls.at(-1)?.action, 'upload_assets_from_folder');
  assert.equal(calls.at(-1)?.args.dryRun, true);
  assert.equal(api.assetReport?.scanDigest, 'dg1');
  assert.equal(uploaded, 0);

  // Confirmation cancelled: no upload request, no digest sent.
  dom.window.confirm = () => false;
  const before = calls.length;
  await act(async () => {
    await api.handleUploadAssets(false);
  });
  assert.equal(calls.length, before);

  // Confirmed: upload uses the dry-run digest and notifies the parent once.
  dom.window.confirm = () => true;
  await act(async () => {
    await api.handleUploadAssets(false);
  });
  const upload = calls.at(-1)!;
  assert.equal(upload.action, 'upload_assets_from_folder');
  assert.equal(upload.args.dryRun, false);
  assert.equal(upload.args.expectedScanDigest, 'dg1');
  assert.equal(upload.args.projectId, 7);
  assert.equal(uploaded, 1);

  // Changing the folder invalidates the previous scan.
  await act(async () => {
    api.setAssetFolder('另一目录');
  });
  errors.length = 0;
  await act(async () => {
    await api.handleUploadAssets(false);
  });
  assert.match(errors.at(-1) ?? '', /先扫描预览/);

  // Reset clears the report and restores the given folder.
  await act(async () => {
    api.reset('资产');
  });
  assert.equal(api.assetReport, null);
  assert.equal(api.assetFolder, '资产');

  await act(async () => root.unmount());
});

test('上传 hook：单图缺少文件时给出提示，选择文件夹后填入路径', async () => {
  const errors: string[] = [];
  let api!: ReturnType<typeof useAssetUploads>;
  function Probe() {
    api = useAssetUploads({
      invoke: async (action) => (action === 'pick_folder' ? { path: 'D:/picked' } : {}),
      view: fakeView(),
      historical: false,
      t,
      setError: (v) => errors.push(String(v)),
      setMessage: () => undefined,
      onUploaded: () => undefined
    });
    return null;
  }
  const root = createRoot(dom.window.document.getElementById('root')!);
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await act(async () => {
    await api.handleUploadSingleAsset();
  });
  assert.match(errors.at(-1) ?? '', /选择要上传/);
  await act(async () => {
    await api.handlePickAssetFolder();
  });
  assert.equal(api.assetFolder, 'D:/picked');
  await act(async () => root.unmount());
});
