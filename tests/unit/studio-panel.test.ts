import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { buttonByText, installDom } from '../helpers/dom.ts';
import { StudioPanel } from '../../src/client/StudioPanel.tsx';
import type { Translate } from '../../src/client/translations.ts';
import type { StudioViewSnapshot } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

const shot = {
  id: '1-1',
  episode: 1,
  segmentNo: 1,
  duration: 5,
  heading: '1-1 里屋 日',
  source: '原文',
  direction: '正文',
  prefix: '前缀',
  prompt: '提示词',
  baseDigest: 'd1',
  modelCode: '',
  lineage: 'l1',
  issues: [],
  references: [],
  positions: {},
  voiceOnly: []
};

function snapshot(): StudioViewSnapshot {
  return {
    workspaceRoot: 'D:/w',
    planningVersion: 2,
    selectedProject: { id: 7, name: '项目甲' },
    plan: {
      workspaceRoot: 'D:/w',
      scriptName: '剧本.txt',
      revision: 'r1',
      mode: 'workbench',
      templateId: 'tpl-1',
      modelCode: '',
      aspectRatio: '9:16',
      resolution: '480p',
      maxSeconds: 45,
      shots: [shot],
      selectedProject: { id: 7, name: '项目甲' },
      assetsCatalog: [],
      colors: {},
      ownerScope: 'owner',
      sourceDigest: 'sd'
    },
    jobs: [],
    scripts: ['剧本.txt'],
    templates: [{ id: 'tpl-1', name: '模板一', version: 1, description: '', body: '' }],
    models: [],
    options: {},
    connection: { status: 'connected', server: 'production', workbenchUrl: 'https://example.invalid', points: 100 },
    restored: []
  } as unknown as StudioViewSnapshot;
}

test('StudioPanel 集成：首次加载展示镜头表，可切换到设置页', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const calls: Array<{ action: string; args: Record<string, unknown> }> = [];
  const home = () => ({
    planningVersion: 2,
    connection: {
      status: 'connected',
      server: 'production',
      workbenchUrl: 'https://example.invalid',
      points: 100,
      accountKey: 'acct'
    },
    templates: [{ id: 'tpl-1', name: '模板一', version: 1, aspectRatio: '9:16', description: '', body: '' }],
    models: [],
    recent: [{ path: 'D:/w', script: '剧本.txt', shots: 1, projectId: 7 }],
    restored: []
  });
  const call = async (payload: { action: string; args?: Record<string, unknown> }) => {
    calls.push({ action: payload.action, args: payload.args ?? {} });
    if (payload.action === 'home') return home();
    if (payload.action === 'view') return snapshot();
    if (payload.action === 'archive') return { total: 0, offset: 0, entries: [], more: false, unreadable: 0 };
    return {};
  };
  await act(async () => {
    root.render(
      React.createElement(StudioPanel, {
        sessionId: 'panel-session-1',
        call: call as never,
        fillDraft: () => true,
        t,
        visible: true,
        lang: 'zh',
        globalPanel: false
      })
    );
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  // A new conversation shows the fresh landing page and never auto-loads the previous workspace.
  assert.deepEqual(
    calls.map((c) => c.action),
    ['home']
  );
  assert.ok(container.querySelector('section.jx-start'), 'fresh landing hero is shown');
  const recentButton = container.querySelector('.jx-shortcuts button') as HTMLButtonElement | null;
  assert.ok(recentButton, 'recent workspace entry is offered on the landing page');
  await act(async () => {
    recentButton!.click();
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  const viewCall = calls.find((c) => c.action === 'view');
  assert.ok(viewCall, 'opening a workspace requests the real view');
  assert.equal(viewCall!.args.workspaceDir, 'D:/w');
  assert.match(container.textContent ?? '', /1-1/);
  const boardSection = container.querySelector('section.jx-board') as HTMLElement | null;
  assert.ok(boardSection, 'board section exists');
  assert.equal(boardSection!.hidden, false, 'board is the landing page for a planned workspace');

  // Navigate to setup through the header navigation.
  const setupButton = container.querySelector('button[aria-label="setup"]') as HTMLButtonElement | null;
  assert.ok(setupButton, 'setup nav button exists');
  await act(async () => {
    setupButton!.click();
  });
  const setupSection = container.querySelector('section.jx-setup') as HTMLElement;
  assert.equal(setupSection.hidden, false);
  assert.equal(boardSection!.hidden, true);
  await act(async () => root.unmount());
});

test('StudioPanel 集成：加载失败显示重试，点击重试再次请求', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  let attempts = 0;
  const call = async (payload: { action: string }) => {
    if (payload.action === 'home') {
      attempts++;
      throw new Error('网络故障');
    }
    return {};
  };
  await act(async () => {
    root.render(
      React.createElement(StudioPanel, {
        sessionId: 'panel-session-2',
        call: call as never,
        fillDraft: () => true,
        t,
        visible: true,
        lang: 'zh',
        globalPanel: false
      })
    );
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.equal(attempts, 1);
  assert.match(container.textContent ?? '', /网络故障/);
  await act(async () => {
    buttonByText(container, 'retryLoad').click();
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.equal(attempts, 2);
  await act(async () => root.unmount());
});
