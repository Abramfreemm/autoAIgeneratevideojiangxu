import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { useProjectBinding, type UseProjectBindingOptions } from '../../src/client/useProjectBinding.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { ProjectPlan } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function makeHarness(plan: ProjectPlan | null) {
  const calls: Array<{ action: string; args: Record<string, unknown> }> = [];
  const log: string[] = [];
  let refreshed = 0;
  const options: UseProjectBindingOptions = {
    invoke: async (action, args = {}) => {
      calls.push({ action, args });
      if (action === 'list_projects')
        return [
          { id: 7, name: '项目甲' },
          { id: 8, name: '项目乙' }
        ];
      return {};
    },
    t,
    plan,
    clearQuote: () => log.push('clearQuote'),
    resetProduction: () => log.push('resetProduction'),
    setAudit: (v) => log.push(`audit:${String(typeof v === 'function' ? 'fn' : v)}`),
    setScope: (v) => log.push(`scope:${String(v)}`),
    setAssetReport: () => log.push('assetReport'),
    setDraftText: () => log.push('draft'),
    setMessage: (v) => log.push(`message:${String(typeof v === 'function' ? 'fn' : v)}`),
    refresh: async () => {
      refreshed++;
      return undefined;
    }
  };
  return { options, calls, log, refreshCount: () => refreshed };
}

test('项目绑定 hook：查询项目并展示结果', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const h = makeHarness(null);
  let api!: ReturnType<typeof useProjectBinding>;
  function Probe() {
    api = useProjectBinding(h.options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await act(async () => {
    api.setProjectQuery('项目');
  });
  await act(async () => {
    await api.handleQueryProjects();
  });
  assert.deepEqual(h.calls.at(-1), { action: 'list_projects', args: { name: '项目' } });
  assert.equal(api.projects.length, 2);
  assert.equal(h.log.at(-1), 'message:找到 2 个手动抽项目');
  await act(async () => root.unmount());
});

test('项目绑定 hook：切换项目需确认并携带替换版本，同时清空旧项目状态', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const plan = {
    revision: 'r1',
    scriptName: '剧本.txt',
    shots: [{}],
    selectedProject: { id: 7, name: '项目甲' }
  } as unknown as ProjectPlan;
  const h = makeHarness(plan);
  let api!: ReturnType<typeof useProjectBinding>;
  function Probe() {
    api = useProjectBinding(h.options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });

  // Declining the confirmation does nothing.
  dom.window.confirm = () => false;
  await act(async () => {
    await api.handleSelectProject({ id: 8, name: '项目乙' } as never);
  });
  assert.equal(h.calls.length, 0);
  assert.equal(h.refreshCount(), 0);

  // Confirming sends replaceRevision and clears state tied to the old project.
  dom.window.confirm = () => true;
  await act(async () => {
    await api.handleSelectProject({ id: 8, name: '项目乙' } as never);
  });
  const call = h.calls.at(-1)!;
  assert.equal(call.action, 'select_project');
  assert.deepEqual(call.args, { projectId: 8, replaceRevision: 'r1' });
  assert.deepEqual(
    h.log.filter((x) => !x.startsWith('message')),
    ['clearQuote', 'audit:', 'scope:shot', 'resetProduction', 'assetReport', 'draft']
  );
  assert.equal(h.log.at(-1), 'message:已绑定项目 #8 项目乙');
  assert.equal(h.refreshCount(), 1);

  // Same project does not need confirmation or a replace token.
  await act(async () => {
    await api.handleSelectProject({ id: 7, name: '项目甲' } as never);
  });
  assert.deepEqual(h.calls.at(-1)?.args, { projectId: 7 });
  await act(async () => root.unmount());
});
