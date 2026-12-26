import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { Simulate } from 'react-dom/test-utils';
import { buttonByText, installDom } from '../helpers/dom.ts';
import { SetupSection, type SetupSectionProps } from '../../src/client/SetupSection.tsx';
import type { Translate } from '../../src/client/translations.ts';
import type { StudioViewSnapshot } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function view(scripts: string[]): StudioViewSnapshot {
  return {
    workspaceRoot: 'D:/tmp/demo',
    selectedProject: { id: 7, name: '测试项目' },
    plan: null,
    jobs: [],
    scripts,
    templates: [{ id: 'tpl-1', name: '模板一', version: 1, description: '', body: '' }],
    models: [],
    options: {},
    connection: { status: 'connected', server: 'production', workbenchUrl: 'https://example.invalid', points: 100 },
    restored: []
  } as unknown as StudioViewSnapshot;
}

function makeProps(overrides: Partial<SetupSectionProps> = {}) {
  const calls: string[] = [];
  const args: unknown[][] = [];
  const rec =
    (name: string) =>
    (...a: unknown[]) => {
      calls.push(name);
      args.push(a);
    };
  const props: SetupSectionProps = {
    view: view(['剧本甲.txt', '剧本乙.docx']),
    plan: null,
    t,
    lang: 'zh',
    busy: false,
    dirty: false,
    historical: false,
    configChanged: false,
    connected: true,
    audit: '',
    folderInput: 'D:/tmp/demo',
    projectQuery: '',
    projects: [{ id: 7, name: '测试项目' } as never],
    script: '剧本甲.txt',
    mode: 'workbench',
    templateId: 'tpl-1',
    modelCode: '',
    aspectRatio: '9:16',
    resolution: '480p',
    maxSeconds: 45,
    episodeInput: '',
    allowMissing: false,
    outputDirInput: '匠序/成片与尾帧',
    snippetStrategy: 'episode',
    currentTemplate: undefined,
    proposed: undefined,
    section: (page) => ({ className: 'jx-section', hidden: false, 'aria-label': page }),
    action: (text, fn, disabled = false) =>
      React.createElement('button', { type: 'button', disabled, onClick: fn }, text),
    go: rec('go') as never,
    runAction: () => undefined,
    loadWorkspaceFolder: async (path: string) => {
      rec('loadWorkspaceFolder')(path);
    },
    handlePickFolder: async () => {
      rec('handlePickFolder')();
    },
    handleBuild: async (adopt?: boolean) => {
      rec('handleBuild')(adopt);
    },
    handleQueryProjects: async () => {
      rec('handleQueryProjects')();
    },
    handleSelectProject: async (p) => {
      rec('handleSelectProject')(p.id);
    },
    handlePickOutputDir: async () => {
      rec('handlePickOutputDir')();
    },
    handleUseOutputDir: async () => {
      rec('handleUseOutputDir')();
    },
    inspect: async () => {
      rec('inspect')();
    },
    handleRefresh: async () => {
      rec('handleRefresh')();
    },
    refresh: async () => {
      rec('refresh')();
      return undefined;
    },
    setScript: rec('setScript') as never,
    setMode: rec('setMode') as never,
    setTemplateId: rec('setTemplateId') as never,
    setModelCode: rec('setModelCode') as never,
    setAspectRatio: rec('setAspectRatio') as never,
    setResolution: rec('setResolution') as never,
    setMaxSeconds: rec('setMaxSeconds') as never,
    setEpisodeInput: rec('setEpisodeInput') as never,
    setAllowMissing: rec('setAllowMissing') as never,
    setOutputDirInput: rec('setOutputDirInput') as never,
    setFolderInput: rec('setFolderInput') as never,
    setSnippetStrategy: rec('setSnippetStrategy') as never,
    setProjectQuery: rec('setProjectQuery') as never,
    setProposal: rec('setProposal') as never,
    ...overrides
  };
  return { props, calls, args };
}

test('设置区组件：载入目录、选择文件夹与生成按钮', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { props, calls, args } = makeProps();
  await act(async () => {
    root.render(React.createElement(SetupSection, props));
  });
  assert.equal(container.querySelector('select')?.value, '剧本甲.txt');
  await act(async () => {
    buttonByText(container, '载入').click();
  });
  assert.equal(calls.at(-1), 'loadWorkspaceFolder');
  assert.deepEqual(args.at(-1), ['D:/tmp/demo']);
  await act(async () => {
    buttonByText(container, '选择文件夹').click();
  });
  assert.equal(calls.at(-1), 'handlePickFolder');
  await act(async () => {
    buttonByText(container, '查询项目').click();
  });
  assert.equal(calls.at(-1), 'handleQueryProjects');
  await act(async () => {
    buttonByText(container, '测试项目 #7').click();
  });
  assert.equal(calls.at(-1), 'handleSelectProject');
  assert.deepEqual(args.at(-1), [7]);
  await act(async () => {
    buttonByText(container, '生成分镜与站位').click();
  });
  assert.equal(calls.at(-1), 'handleBuild');
  assert.deepEqual(args.at(-1), [undefined]);

  // Dirty state blocks loading and rebuilding.
  await act(async () => {
    root.render(React.createElement(SetupSection, { ...props, dirty: true }));
  });
  assert.equal(buttonByText(container, '载入').disabled, true);
  assert.equal(buttonByText(container, '生成分镜与站位').disabled, true);
  await act(async () => root.unmount());
});

test('设置区组件：选择剧本与项目检索输入回调', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { props, calls, args } = makeProps();
  await act(async () => {
    root.render(React.createElement(SetupSection, props));
  });
  const scriptSelect = container.querySelector('select')!;
  await act(async () => {
    scriptSelect.value = '剧本乙.docx';
    scriptSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
  assert.equal(calls.at(-1), 'setScript');
  assert.deepEqual(args.at(-1), ['剧本乙.docx']);
  const query = container.querySelector('input[placeholder="按项目名检索手动抽项目"]') as HTMLInputElement;
  await act(async () => {
    Simulate.change(query, { target: { value: '荒年' } } as never);
  });
  assert.equal(calls.at(-1), 'setProjectQuery');
  assert.deepEqual(args.at(-1), ['荒年']);
  await act(async () => root.unmount());
});
