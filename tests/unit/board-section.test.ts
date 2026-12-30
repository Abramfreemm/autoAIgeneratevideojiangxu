import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { buttonByText, installDom } from '../helpers/dom.ts';
import { BoardSection, type BoardSectionProps } from '../../src/client/BoardSection.tsx';
import type { Translate } from '../../src/client/translations.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

const shot = {
  id: '1-1',
  episode: 1,
  segmentNo: 1,
  duration: 5,
  heading: '1-1 里屋 日',
  source: '△ 陆川醒来。\n陆川：这是哪里？',
  direction: '新正文。陆川：这是哪里？',
  prefix: '前缀',
  baseDigest: 'd1',
  axisSummary: '',
  positions: {},
  references: [],
  issues: [{ code: 'EDIT_NEEDS_REVIEW', severity: 'error', message: '需要复核' }],
  voiceOnly: [],
  lineage: 'l1'
};

function makeProps() {
  const calls: string[] = [];
  const rec = (name: string) => {
    calls.push(name);
  };
  const props = {
    t,
    lang: 'zh',
    plan: {
      workspaceRoot: 'D:/tmp/demo',
      scriptName: '剧本.txt',
      revision: 'r1',
      mode: 'workbench',
      assetsCatalog: [],
      colors: {},
      shots: [shot]
    },
    view: {
      workspaceRoot: 'D:/tmp/demo',
      selectedProject: { id: 7, name: '测试项目' },
      jobs: [],
      options: {
        edits: {
          '1-1': { baseDigest: 'old', direction: '旧手工稿。陆川：这是哪里？', prefix: '旧前缀', source: '旧原文' }
        }
      },
      connection: { status: 'connected' }
    },
    rows: [shot],
    activeIdx: 0,
    activeShot: shot,
    review: false,
    busy: false,
    dirty: false,
    historical: false,
    configChanged: false,
    locked: false,
    state: {
      available: ['1-1'],
      eligible: new Set(['1-1']),
      next: [],
      retry: [],
      succeeded: new Set<string>(),
      statusOf: () => 'ready'
    },
    checked: new Set<string>(),
    scope: 'shot',
    setScope: () => undefined,
    editOpen: true,
    setEditOpen: () => undefined,
    issuesOpen: false,
    setIssuesOpen: () => undefined,
    resetEdit: 0,
    setResetEdit: () => undefined,
    draftText: '',
    error: '',
    hasPlate: false,
    issueReport: null,
    editorRef: React.createRef<HTMLDivElement>(),
    directionEl: React.createRef<HTMLTextAreaElement>(),
    prefixEl: React.createRef<HTMLTextAreaElement>(),
    sourceEl: React.createRef<HTMLTextAreaElement>(),
    action: (text: string, fn: () => void, disabled = false) =>
      React.createElement('button', { type: 'button', disabled, onClick: fn }, text),
    runAction: (task: Promise<unknown>) => {
      void task;
    },
    go: () => undefined,
    chooseShot: () => true,
    changeSelection: () => undefined,
    markDirty: () => rec('markDirty'),
    refresh: async () => undefined,
    handleBindRef: async () => undefined,
    handleExportIssueReport: async () => undefined,
    handlePlate: async () => undefined,
    handleSaveDirection: async () => {
      rec('handleSaveDirection');
    },
    prepareDraft: () => undefined,
    showImage: async () => undefined,
    setDirty: () => undefined,
    setError: () => undefined,
    section: (page: string) => ({ className: 'jx-section', hidden: false, 'aria-label': page })
  } as unknown as BoardSectionProps;
  return { props, calls };
}

test('镜头表组件：待复核提示、放入旧正文与确认使用新稿', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { props, calls } = makeProps();
  await act(async () => {
    root.render(React.createElement(BoardSection, props));
  });
  assert.match(container.textContent ?? '', /旧手工稿仅供比对/);
  const direction = container.querySelector('textarea[aria-label="分镜正文"]') as HTMLTextAreaElement;
  assert.ok(direction, 'direction textarea should render');
  await act(async () => {
    buttonByText(container, '将旧正文放入编辑框').click();
  });
  assert.equal(direction.value, '旧手工稿。陆川：这是哪里？');
  assert.equal(calls.at(-1), 'markDirty');

  // Declining the confirmation does not save.
  dom.window.confirm = () => false;
  await act(async () => {
    buttonByText(container, '确认使用下方新稿').click();
  });
  assert.equal(calls.includes('handleSaveDirection'), false);

  dom.window.confirm = () => true;
  await act(async () => {
    buttonByText(container, '确认使用下方新稿').click();
  });
  assert.equal(calls.filter((c) => c === 'handleSaveDirection').length, 1);

  // Unsaved edits disable both manual-review buttons.
  await act(async () => {
    root.render(React.createElement(BoardSection, { ...props, dirty: true }));
  });
  assert.equal(buttonByText(container, '将旧正文放入编辑框').disabled, true);
  assert.equal(buttonByText(container, '确认使用下方新稿').disabled, true);
  await act(async () => root.unmount());
});

test('分镜稿标签页内可直接编辑并保存正文，切换标签不丢失输入', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { props, calls } = makeProps();
  await act(async () => {
    root.render(React.createElement(BoardSection, props));
  });
  assert.ok(!(container.textContent ?? '').includes('editText'), '编辑分镜独立面板已移除');
  const tabs = [...container.querySelectorAll('.jx-tabs button')];
  const timingTab = tabs.find((b) => (b.textContent ?? '') === 'timingNotes') as HTMLButtonElement;
  assert.equal(timingTab.getAttribute('aria-pressed'), 'true', '分镜稿为默认标签');
  const direction = container.querySelector('textarea[aria-label="分镜正文"]') as HTMLTextAreaElement;
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(direction, '修改后的正文。陆川：这是哪里？');
  });
  assert.equal(direction.readOnly, false);
  assert.equal(direction.disabled, false);
  assert.equal(props.directionEl.current, direction, '保存读取的正是分镜稿内的编辑框');
  assert.equal(props.prefixEl.current, container.querySelector('textarea[aria-label="提示词前缀"]'));
  assert.equal(props.sourceEl.current, container.querySelector('textarea[aria-label="原文"]'));

  const rawTab = tabs.find((b) => (b.textContent ?? '') === 'rawScript') as HTMLButtonElement;
  await act(async () => {
    rawTab.click();
  });
  assert.ok(container.querySelector('.jx-paper:not([hidden])')?.textContent?.includes('陆川醒来'));
  await act(async () => {
    timingTab.click();
  });
  assert.equal(direction.value, '修改后的正文。陆川：这是哪里？', '切回分镜稿后未保存的输入仍在');

  await act(async () => {
    root.render(React.createElement(BoardSection, { ...props, dirty: true }));
  });
  await act(async () => {
    buttonByText(container, 'editSaved').click();
  });
  assert.equal(calls.filter((c) => c === 'handleSaveDirection').length, 1);
  await act(async () => root.unmount());
});
