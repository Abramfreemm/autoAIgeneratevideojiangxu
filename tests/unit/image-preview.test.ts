import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { useImagePreview, type UseImagePreviewOptions } from '../../src/client/useImagePreview.ts';
import type { Translate } from '../../src/client/translations.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

test('图片预览 hook：本地图加载、非法地址报错、取消与上下文变化清空预览', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const calls: string[] = [];
  const errors: string[] = [];
  const workspaceRef = { current: 'D:/w' };
  const base: UseImagePreviewOptions = {
    call: async (payload) => {
      calls.push(payload.action);
      return { dataUri: 'data:image/png;base64,AAAA' };
    },
    t,
    visible: true,
    workspaceRef,
    setError: (v) => errors.push(String(v)),
    resetKey: {
      sessionId: 's',
      workspaceRoot: 'D:/w',
      planRevision: 'r1',
      page: 'board',
      review: false,
      activeShotId: '1-1'
    }
  };
  let api!: ReturnType<typeof useImagePreview>;
  function Probe({ options }: { options: UseImagePreviewOptions }) {
    api = useImagePreview(options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe, { options: base }));
  });

  await act(async () => {
    await api.showImage({ localPath: '资产/甲.png', label: '甲' });
  });
  assert.equal(calls.at(-1), 'preview_local_image');
  assert.deepEqual(api.preview, { src: 'data:image/png;base64,AAAA', label: '甲' });
  assert.equal(api.imagePending, false);

  // Untrusted remote URL is refused and reported.
  errors.length = 0;
  const before = calls.length;
  await act(async () => {
    await api.showImage({ url: 'https://evil.example/x.png', label: '坏图' });
  });
  assert.equal(calls.length, before);
  assert.equal(errors.at(-1), 'broken');

  // Label falls back to slotKey, remote trusted URLs are used directly.
  await act(async () => {
    await api.showImage({ url: 'https://qcdn-ai.lingjudongman.com/a.png', label: '', slotKey: '人物·甲' });
  });
  assert.deepEqual(api.preview, {
    src: 'https://qcdn-ai.lingjudongman.com/a.png',
    label: '人物·甲'
  });

  await act(async () => {
    api.cancelPreview();
  });
  assert.equal(api.preview, null);

  // Changing the reset key clears the preview.
  await act(async () => {
    await api.showImage({ localPath: '资产/甲.png', label: '甲' });
  });
  assert.ok(api.preview);
  await act(async () => {
    root.render(
      React.createElement(Probe, {
        options: { ...base, resetKey: { ...base.resetKey, page: 'production', activeShotId: '1-2' } }
      })
    );
  });
  assert.equal(api.preview, null);

  // Hidden panel: no request is made.
  await act(async () => {
    root.render(React.createElement(Probe, { options: { ...base, visible: false } }));
  });
  const count = calls.length;
  await act(async () => {
    await api.showImage({ localPath: '资产/甲.png', label: '甲' });
  });
  assert.equal(calls.length, count);
  assert.equal(api.preview, null);
  await act(async () => root.unmount());
});
