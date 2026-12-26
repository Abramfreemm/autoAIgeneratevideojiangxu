import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { usePlanForm } from '../../src/client/usePlanForm.ts';
import { formatEpisodeSelection } from '../../src/shared/episodes.ts';
import type { StudioViewSnapshot } from '../../src/shared/types.ts';

function view(overrides: Record<string, unknown>): StudioViewSnapshot {
  return {
    scripts: [],
    templates: [],
    options: {},
    ...overrides
  } as unknown as StudioViewSnapshot;
}

test('编排表单 hook：从快照回填选项，切换工作区时恢复默认值', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  let api!: ReturnType<typeof usePlanForm>;
  function Probe() {
    api = usePlanForm();
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  assert.equal(api.script, '');
  assert.equal(api.mode, 'workbench');

  await act(async () => {
    api.applySnapshot(
      view({
        scripts: ['剧本甲.txt', '剧本乙.docx'],
        templates: [{ id: 't1' }],
        options: {
          mode: 'flexible',
          templateId: 't2',
          modelCode: 'm1',
          aspectRatio: '16:9',
          resolution: '1080p',
          maxSeconds: 30,
          script: '剧本乙.docx',
          episodeSelection: [1, 3],
          outputDir: '成片',
          snippetStrategy: 'dedicated',
          allowMissingAssets: true
        }
      }),
      false
    );
  });
  assert.equal(api.script, '剧本乙.docx');
  assert.equal(api.mode, 'flexible');
  assert.equal(api.templateId, 't2');
  assert.equal(api.modelCode, 'm1');
  assert.equal(api.aspectRatio, '16:9');
  assert.equal(api.resolution, '1080p');
  assert.equal(api.maxSeconds, 30);
  assert.equal(api.episodeInput, formatEpisodeSelection([1, 3]));
  assert.equal(api.outputDirInput, '成片');
  assert.equal(api.snippetStrategy, 'dedicated');
  assert.equal(api.allowMissing, true);

  // Different workspace: defaults return, then that workspace's own options apply.
  await act(async () => {
    api.applySnapshot(view({ scripts: ['新剧本.txt'], templates: [{ id: 't3' }], options: {} }), true);
  });
  assert.equal(api.script, '新剧本.txt');
  assert.equal(api.templateId, 't3');
  assert.equal(api.mode, 'workbench');
  assert.equal(api.aspectRatio, '9:16');
  assert.equal(api.resolution, '480p');
  assert.equal(api.maxSeconds, 45);
  assert.equal(api.modelCode, '');
  assert.equal(api.outputDirInput, '匠序/成片与尾帧');

  // A script that disappeared from the folder is replaced by the first available one.
  await act(async () => {
    api.setScript('已删除.txt');
  });
  await act(async () => {
    api.applySnapshot(view({ scripts: ['可用.txt'], templates: [{ id: 't3' }], options: {} }), false);
  });
  assert.equal(api.script, '可用.txt');
  await act(async () => root.unmount());
});
