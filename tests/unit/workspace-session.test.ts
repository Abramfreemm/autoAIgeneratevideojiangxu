import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { useWorkspaceSession, type UseWorkspaceSessionOptions } from '../../src/client/useWorkspaceSession.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { IssueReportExport, StudioViewSnapshot } from '../../src/shared/types.ts';
import type { Page } from '../../src/client/Director.tsx';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function makeSnapshot(root: string, shots: number): StudioViewSnapshot {
  return {
    workspaceRoot: root,
    planningVersion: 2,
    plan: shots ? { revision: 'r1', shots: Array.from({ length: shots }, (_, i) => ({ id: `1-${i + 1}` })) } : null,
    jobs: [],
    scripts: ['s.txt'],
    templates: [{ id: 'tpl-1' }],
    models: [],
    options: {},
    selectedProject: { id: 7, name: '项目甲' },
    connection: { status: 'connected' }
  } as unknown as StudioViewSnapshot;
}

function makeHarness() {
  const calls: Array<{ action: string; args: Record<string, unknown> }> = [];
  const log: string[] = [];
  const setters = {
    page: 'setup' as Page,
    review: true,
    editOpen: true,
    issuesOpen: true,
    activeIdx: 5,
    draft: 'x',
    issueReport: null as IssueReportExport | null,
    audit: 'old',
    scope: 'all' as 'shot' | 'scene' | 'episode' | 'all',
    folder: ''
  };
  let cleared = 0;
  let resetCount = 0;
  let applyCount = 0;
  let viewSnapshot = makeSnapshot('D:/w1', 2);
  const homeSnapshot = {
    planningVersion: 2,
    connection: {
      status: 'connected',
      server: 'production',
      workbenchUrl: 'https://example.invalid',
      points: 100,
      accountKey: 'acct'
    },
    templates: [{ id: 'tpl-1', name: '模板', version: 1, aspectRatio: '9:16', description: '', body: '' }],
    models: [],
    recent: [{ path: 'D:/w1', script: 's.txt', shots: 2, projectId: 7 }],
    restored: []
  };
  const options: UseWorkspaceSessionOptions = {
    sessionId: 's1',
    visible: true,
    dirty: false,
    call: async (payload) => {
      calls.push({ action: payload.action, args: payload.args ?? {} });
      if (payload.action === 'home') return homeSnapshot;
      if (payload.action === 'view') return viewSnapshot;
      if (payload.action === 'pick_folder') return { path: 'D:/w2' };
      return { ok: true };
    },
    t,
    panelRef: React.createRef<HTMLDivElement>(),
    setPage: (v) => {
      setters.page = typeof v === 'function' ? v(setters.page) : v;
    },
    setEditOpen: (v) => {
      setters.editOpen = typeof v === 'function' ? v(setters.editOpen) : v;
    },
    setIssuesOpen: (v) => {
      setters.issuesOpen = typeof v === 'function' ? v(setters.issuesOpen) : v;
    },
    setReview: (v) => {
      setters.review = typeof v === 'function' ? v(setters.review) : v;
    },
    setActiveIdx: (v) => {
      setters.activeIdx = typeof v === 'function' ? v(setters.activeIdx) : v;
    },
    setDraftText: (v) => {
      setters.draft = typeof v === 'function' ? v(setters.draft) : v;
    },
    setIssueReport: (v) => {
      setters.issueReport = typeof v === 'function' ? v(setters.issueReport) : v;
    },
    setAudit: (v) => {
      setters.audit = typeof v === 'function' ? v(setters.audit) : v;
    },
    setScope: (v) => {
      setters.scope = typeof v === 'function' ? v(setters.scope) : v;
    },
    setFolderInput: (v) => {
      setters.folder = typeof v === 'function' ? v(setters.folder) : v;
    },
    clearQuote: () => {
      cleared++;
    },
    resetForWorkspaceChange: () => {
      resetCount++;
    },
    applySnapshot: () => {
      applyCount++;
    }
  };
  return {
    options,
    calls,
    log,
    setters,
    counts: () => ({ cleared, resetCount, applyCount }),
    setSnapshot: (snapshot: StudioViewSnapshot) => {
      viewSnapshot = snapshot;
    }
  };
}

test('工作区会话 hook：刷新快照、切换工作区时重置状态并落到镜头表', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const h = makeHarness();
  let api!: ReturnType<typeof useWorkspaceSession>;
  function Probe() {
    api = useWorkspaceSession(h.options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  // A brand-new conversation starts at the fresh landing page: only `home` is requested.
  assert.deepEqual(
    h.calls.map((c) => c.action),
    ['home']
  );
  assert.equal(api.view?.workspaceRoot, '');
  assert.equal(api.view?.plan, null);
  assert.equal(api.view?.recent?.[0]?.path, 'D:/w1');
  assert.equal(h.setters.page, 'setup');
  assert.equal(h.counts().applyCount, 0);
  assert.equal(h.counts().resetCount, 0);

  // Opening a workspace from the landing page loads the real view and starts the session.
  await act(async () => {
    await api.loadWorkspaceFolder('D:/w1');
  });
  assert.equal(h.calls.at(-1)?.action, 'view');
  assert.deepEqual(h.calls.at(-1)?.args, { workspaceDir: 'D:/w1' });
  assert.equal(api.view?.workspaceRoot, 'D:/w1');
  assert.equal(h.setters.page, 'board');
  assert.equal(h.setters.folder, 'D:/w1');
  assert.equal(api.workspaceRef.current, 'D:/w1');
  assert.equal(h.counts().applyCount, 1);
  assert.equal(h.counts().resetCount, 1);

  // invoke adds the current workspace, except for pick_folder.
  await act(async () => {
    await api.invoke('build_plan', { script: 's.txt' });
  });
  const call = h.calls.at(-1)!;
  assert.deepEqual(call.args, { workspaceDir: 'D:/w1', script: 's.txt' });
  assert.ok(h.counts().cleared >= 1);
  await act(async () => {
    await api.invoke('pick_folder');
  });
  assert.deepEqual(h.calls.at(-1)?.args, {});

  // An empty folder path is rejected without any request.
  await act(async () => {
    await api.loadWorkspaceFolder('   ');
  });
  assert.equal(api.error, '请输入工程文件夹路径');

  // Switching workspace resets UI state and applies the new snapshot.
  await act(async () => {
    h.setSnapshot(makeSnapshot('D:/w2', 3));
    await api.refresh('D:/w2');
  });
  assert.equal(h.counts().resetCount, 2);
  assert.equal(h.counts().applyCount, 2);
  assert.equal(h.setters.editOpen, false);
  assert.equal(h.setters.issuesOpen, false);
  assert.equal(h.setters.audit, '');
  assert.equal(h.setters.scope, 'shot');
  assert.equal(h.setters.page, 'board');
  assert.equal(api.workspaceRef.current, 'D:/w2');
  await act(async () => root.unmount());
});

test('工作区会话 hook：脏状态阻止写操作和目录切换，读同步仍可执行', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const h = makeHarness();
  const dirtyOptions = { ...h.options, dirty: true };
  let api!: ReturnType<typeof useWorkspaceSession>;
  function Probe() {
    api = useWorkspaceSession(dirtyOptions);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  const before = h.calls.length;
  await assert.rejects(() => api.invoke('build_plan', { script: 's.txt' }), /dirty/);
  assert.equal(h.calls.length, before);
  assert.equal(api.error, 'dirty');
  await act(async () => {
    await api.loadWorkspaceFolder('D:/w2');
  });
  assert.equal(h.calls.length, before);
  await act(async () => {
    await api.invoke('sync_report', {});
  });
  assert.equal(h.calls.at(-1)?.action, 'sync_report');
  await act(async () => root.unmount());
});
