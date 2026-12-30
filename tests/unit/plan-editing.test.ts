import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { usePlanEditing, type UsePlanEditingOptions } from '../../src/client/usePlanEditing.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { ProjectPlan, ShotPlan, StudioViewSnapshot } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

const shot = {
  id: '1-1',
  directive: '原文',
  direction: '正文',
  prefix: '前缀',
  source: '原文',
  baseDigest: 'd1',
  issues: [],
  references: [],
  positions: {}
} as unknown as ShotPlan;

function fakePlan(revision: string): ProjectPlan {
  return {
    revision,
    workspaceRoot: 'D:/w',
    mode: 'workbench',
    scriptName: '剧本.txt',
    shots: [shot],
    selectedProject: { id: 7, name: '项目甲' },
    episodeSelection: [1],
    assetsCatalog: [],
    colors: {}
  } as unknown as ProjectPlan;
}

function makeHarness(plan: ProjectPlan | null, viewPlan = plan) {
  const calls: Array<{ action: string; args: Record<string, unknown> }> = [];
  const pages: string[] = [];
  const messages: string[] = [];
  const errors: string[] = [];
  let refreshCount = 0;
  const view = {
    workspaceRoot: 'D:/w',
    planningVersion: 2,
    selectedProject: { id: 7, name: '项目甲' },
    plan: viewPlan,
    scripts: ['剧本.txt'],
    templates: [],
    models: [],
    jobs: [],
    options: { edits: {} },
    connection: { status: 'connected' }
  } as unknown as StudioViewSnapshot;
  let nextPlan = fakePlan('r2');
  const options: UsePlanEditingOptions = {
    invoke: async (action, args = {}) => {
      calls.push({ action, args });
      if (action === 'build_plan') return nextPlan;
      if (action === 'refresh_assets') return { cloudAssetCount: 3, plan: fakePlan('r3') };
      if (action === 'export_issue_report')
        return { relativeMarkdownPath: 'out/a.md', blockingShots: 1, warningShots: 2 };
      return {};
    },
    t,
    view,
    plan,
    rows: plan?.shots ?? [],
    activeShot: shot,
    dirty: false,
    historical: false,
    busy: false,
    scope: 'shot',
    setScope: () => undefined,
    script: '剧本.txt',
    mode: 'workbench',
    templateId: '',
    modelCode: '',
    aspectRatio: '9:16',
    resolution: '480p',
    maxSeconds: 45,
    episodeInput: '',
    allowMissing: false,
    outputDirInput: 'out',
    snippetStrategy: 'episode',
    setOutputDirInput: () => undefined,
    clearQuote: () => undefined,
    resetProduction: () => undefined,
    setActiveIdx: () => undefined,
    setDirty: () => undefined,
    setDraftText: () => undefined,
    setMessage: (v) => messages.push(String(v)),
    setError: (v) => errors.push(String(v)),
    setView: () => undefined,
    setPage: (v) => pages.push(String(v)),
    refresh: async () => {
      refreshCount++;
      return view;
    },
    panelRef: React.createRef<HTMLDivElement>(),
    setAudit: () => undefined,
    setIssueReport: () => undefined,
    fillDraft: () => true,
    directionEl: React.createRef<HTMLTextAreaElement>(),
    prefixEl: React.createRef<HTMLTextAreaElement>(),
    sourceEl: React.createRef<HTMLTextAreaElement>()
  };
  return {
    options,
    calls,
    pages,
    messages,
    errors,
    refreshCount: () => refreshCount,
    setNextPlan: (p: ProjectPlan) => (nextPlan = p)
  };
}

test('编排编辑 hook：无计划时直接编排并跳到镜头表', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const h = makeHarness(null);
  let api!: ReturnType<typeof usePlanEditing>;
  function Probe() {
    api = usePlanEditing(h.options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await act(async () => {
    await api.handleBuild();
  });
  const call = h.calls.at(-1)!;
  assert.equal(call.action, 'build_plan');
  assert.equal(call.args.previewOnly, false);
  assert.equal(call.args.expectedRevision, null);
  assert.equal(call.args.script, '剧本.txt');
  assert.equal(h.refreshCount(), 1);
  assert.equal(h.pages.at(-1), 'board');
  await act(async () => root.unmount());
});

test('编排编辑 hook：已有计划先预览，确认采用才带 expectedProposal 重排', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const plan = fakePlan('r1');
  const h = makeHarness(plan);
  let api!: ReturnType<typeof usePlanEditing>;
  function Probe() {
    api = usePlanEditing(h.options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await act(async () => {
    await api.handleBuild();
  });
  let call = h.calls.at(-1)!;
  assert.equal(call.args.previewOnly, true);
  assert.equal(call.args.expectedRevision, 'r1');
  assert.equal(h.refreshCount(), 0);
  assert.ok(api.proposal, 'preview proposal should be stored');

  await act(async () => {
    await api.handleBuild(true);
  });
  call = h.calls.at(-1)!;
  assert.equal(call.args.previewOnly, false);
  assert.equal(call.args.expectedProposal, 'r2');
  assert.equal(h.refreshCount(), 1);
  assert.equal(h.pages.at(-1), 'board');
  assert.equal(api.proposal, undefined);
  await act(async () => root.unmount());
});

test('编排编辑 hook：脏状态与旧后端阻止编排，刷新图库也先预览', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const h = makeHarness(fakePlan('r1'));
  let api!: ReturnType<typeof usePlanEditing>;
  function Probe() {
    api = usePlanEditing(h.options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  // Dirty blocks build.
  await act(async () => {
    root.unmount();
  });
  const root2 = createRoot(container);
  const dirtyOptions = { ...h.options, dirty: true };
  function Probe2() {
    api = usePlanEditing(dirtyOptions);
    return null;
  }
  await act(async () => {
    root2.render(React.createElement(Probe2));
  });
  const before = h.calls.length;
  await act(async () => {
    await api.handleBuild();
  });
  assert.equal(h.calls.length, before);
  await act(async () => root2.unmount());

  // Outdated backend blocks refresh.
  const root3 = createRoot(container);
  const oldOptions = {
    ...h.options,
    view: { ...h.options.view, planningVersion: 1 } as unknown as StudioViewSnapshot
  };
  function Probe3() {
    api = usePlanEditing(oldOptions);
    return null;
  }
  await act(async () => {
    root3.render(React.createElement(Probe3));
  });
  const beforeRefresh = h.calls.length;
  await act(async () => {
    await api.handleRefresh();
  });
  assert.equal(h.calls.length, beforeRefresh);
  assert.match(h.errors.at(-1) ?? '', /后端尚未更新/);
  await act(async () => root3.unmount());

  // Refresh with preview then adopt carries historical flag and expectedProposal.
  const root4 = createRoot(container);
  function Probe4() {
    api = usePlanEditing(h.options);
    return null;
  }
  await act(async () => {
    root4.render(React.createElement(Probe4));
  });
  await act(async () => {
    await api.handleRefresh();
  });
  let call = h.calls.at(-1)!;
  assert.equal(call.action, 'refresh_assets');
  assert.equal(call.args.previewOnly, true);
  assert.equal(call.args.acknowledgeRestore, false);
  assert.ok(api.proposal && api.proposal.operation === 'refresh_assets');
  await act(async () => {
    await api.handleRefresh(true);
  });
  call = h.calls.at(-1)!;
  assert.equal(call.args.previewOnly, false);
  assert.equal(call.args.expectedProposal, 'r3');
  assert.equal(h.refreshCount(), 1);
  assert.equal(h.pages.at(-1), 'board', 'adopting refreshed assets must land on the shot table');
  await act(async () => root4.unmount());
});
