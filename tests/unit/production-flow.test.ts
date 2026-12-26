import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { useProductionFlow, type UseProductionFlowOptions } from '../../src/client/useProductionFlow.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { ProjectPlan, ShotPlan, StudioViewSnapshot, VideoJobRecord } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function setup() {
  const dom = installDom();
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  return { dom, root };
}

const shots = [
  { id: '1-1', issues: [], references: [], previousShotId: undefined, lineage: 'l1', duration: 5 },
  { id: '1-2', issues: [], references: [], previousShotId: undefined, lineage: 'l2', duration: 5 }
] as unknown as ShotPlan[];

const plan = {
  revision: 'r1',
  shots,
  selectedProject: { id: 7, name: '测试项目' },
  mode: 'workbench'
} as unknown as ProjectPlan;

function makeOptions(overrides: Partial<UseProductionFlowOptions> = {}) {
  const calls: Array<{ action: string; args: Record<string, unknown> }> = [];
  const errors: string[] = [];
  const messages: string[] = [];
  const pages: string[] = [];
  const view = {
    workspaceRoot: 'D:/tmp/demo',
    selectedProject: { id: 7, name: '测试项目' },
    plan,
    jobs: [] as VideoJobRecord[],
    scripts: [],
    templates: [],
    models: [],
    options: {},
    connection: { status: 'connected' }
  } as unknown as StudioViewSnapshot;
  const state = {
    available: ['1-1', '1-2'],
    eligible: new Set(['1-1', '1-2']),
    next: [] as string[],
    retry: [] as string[],
    succeeded: new Set<string>(),
    statusOf: () => 'ready'
  } as unknown as ReturnType<typeof import('../../src/client/production.ts').productionState>;
  let refreshCount = 0;
  const options: UseProductionFlowOptions = {
    invoke: async (action, args = {}) => {
      calls.push({ action, args });
      if (action === 'quote_batch')
        return {
          token: 'tok-1',
          planRevision: 'r1',
          project: { id: 7, name: '测试项目' },
          items: [{ shotId: '1-1', modelName: '模型甲', duration: 5, costPoints: 10 }],
          totalPoints: 10,
          skippedCount: 0
        };
      if (action === 'submit_batch') return { submitted: [{ shotId: '1-1', status: 'pending' }], failed: [] };
      return {};
    },
    call: async () => ({ jobs: [], errors: [] }),
    t,
    view,
    plan,
    rows: shots,
    page: 'production',
    review: false,
    visible: true,
    busy: false,
    dirty: false,
    historical: false,
    configChanged: false,
    state,
    outputDirInput: '匠序/成片与尾帧',
    workspaceRef: { current: 'D:/tmp/demo' },
    panelRef: React.createRef<HTMLDivElement>(),
    setView: () => undefined,
    setError: (v) => errors.push(String(v)),
    setMessage: (v) => messages.push(String(v)),
    setPage: (v) => pages.push(String(v)),
    refresh: async () => {
      refreshCount++;
      return view;
    },
    setActiveIdx: () => undefined,
    setEditOpen: () => undefined,
    setDraftText: () => undefined,
    setScope: () => undefined,
    ...overrides
  };
  return { options, calls, errors, messages, pages, refreshCount: () => refreshCount };
}

test('生产 hook：勾选后核价，确认提交携带预算并清空选择', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { options, calls, errors, pages, refreshCount } = makeOptions();
  let api!: ReturnType<typeof useProductionFlow>;
  function Probe() {
    api = useProductionFlow(options);
    return React.createElement('input', { ref: api.budgetEl, defaultValue: '20' });
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  assert.equal(api.pending, false);
  assert.equal(api.quote, null);

  // Empty selection: quote is refused without any request.
  await act(async () => {
    await api.handleQuote();
  });
  assert.match(errors.at(-1) ?? '', /至少一个可用镜头段/);
  assert.equal(calls.length, 0);

  await act(async () => {
    api.changeSelection(new Set(['1-1']));
  });
  await act(async () => {
    await api.handleQuote();
  });
  assert.equal(calls.at(-1)?.action, 'quote_batch');
  assert.deepEqual(calls.at(-1)?.args, { revision: 'r1', shotIds: ['1-1'], projectId: 7 });
  assert.equal((api.quote as unknown as { token: string } | null)?.token, 'tok-1');
  assert.equal(pages.at(-1), 'production');

  // Changing settings invalidates the quote.
  await act(async () => {
    root.render(React.createElement(Probe, { key: 'stale' }));
  });
  const staleOptions = { ...options, dirty: true };
  await act(async () => {
    root.unmount();
  });
  const root2 = createRoot(container);
  function Probe2() {
    api = useProductionFlow(staleOptions);
    return null;
  }
  await act(async () => {
    root2.render(React.createElement(Probe2));
  });
  assert.equal(api.quote, null);
  await act(async () => root2.unmount());

  // Fresh render: quote then submit uses the budget field and clears selection.
  const fresh = makeOptions();
  let api2!: ReturnType<typeof useProductionFlow>;
  const root3 = createRoot(container);
  function Probe3() {
    api2 = useProductionFlow(fresh.options);
    return React.createElement('input', { ref: api2.budgetEl, defaultValue: '20' });
  }
  await act(async () => {
    root3.render(React.createElement(Probe3));
  });
  await act(async () => {
    api2.changeSelection(new Set(['1-1']));
  });
  await act(async () => {
    await api2.handleQuote();
  });
  await act(async () => {
    await api2.handleSubmit();
  });
  const submit = fresh.calls.find((c) => c.action === 'submit_batch');
  assert.ok(submit, 'submit_batch should be called');
  assert.deepEqual(submit!.args, { token: 'tok-1', maxBudgetPoints: 20 });
  assert.equal(api2.quote, null);
  assert.equal(api2.checked.size, 0);
  assert.equal(fresh.pages.at(-1), 'delivery');
  assert.equal(fresh.refreshCount(), 1);
  assert.equal(refreshCount(), 0);
  await act(async () => root3.unmount());
});

test('生产 hook：切换项目/重置会清空选择、报价与任务反馈', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { options } = makeOptions();
  let api!: ReturnType<typeof useProductionFlow>;
  function Probe() {
    api = useProductionFlow(options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await act(async () => {
    api.changeSelection(new Set(['1-1', '1-2']));
  });
  assert.equal(api.checked.size, 2);
  await act(async () => {
    api.resetAll();
  });
  assert.equal(api.checked.size, 0);
  assert.equal(api.quote, null);
  assert.equal(api.jobReport, null);
  assert.equal(api.pollError, '');
  assert.equal(api.lastCheck, '');
  await act(async () => root.unmount());
});
