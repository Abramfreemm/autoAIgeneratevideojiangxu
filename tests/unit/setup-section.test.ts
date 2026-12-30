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
    naming: {
      namingReport: null,
      namingResult: null,
      namingProgress: null,
      previewAssetNaming: async () => undefined,
      applyAssetNaming: async () => undefined
    },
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
    handleClearCloud: async () => {
      rec('handleClearCloud')();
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

test('设置区组件：灵矩项目按页展示（每页 6 个），可翻页并标记已绑定项目', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const projects = Array.from({ length: 14 }, (_, i) => ({
    id: 100 + i,
    name: `短剧项目 ${100 + i}`,
    workflow: 1,
    type: 1,
    styleType: 2,
    coverUrl: '',
    imgCount: i + 1,
    videoCount: 0,
    updatedAt: '2026-12-22 11:29:29',
    workbenchUrl: 'https://example.invalid'
  }));
  const viewWithBound = {
    ...view(['剧本甲.txt']),
    selectedProject: { id: 103, name: '短剧项目 103' }
  } as StudioViewSnapshot;
  const { props, calls, args } = makeProps({ projects: projects as never, view: viewWithBound });
  await act(async () => {
    root.render(React.createElement(SetupSection, props));
  });
  const rows = () => [...container.querySelectorAll('.jx-project-row')] as HTMLButtonElement[];
  assert.equal(rows().length, 6);
  assert.match(container.querySelector('.jx-project-pager')?.textContent ?? '', /第 1–6 个 · 共 14 个/);
  assert.match(container.textContent ?? '', /短剧项目 100 #100/);
  assert.equal(rows()[3]?.getAttribute('data-active'), 'true');
  assert.match(rows()[3]?.textContent ?? '', /已绑定/);
  assert.equal(rows()[0]?.getAttribute('data-active'), 'false');

  await act(async () => {
    buttonByText(container, '上一页').click();
  });
  assert.equal(buttonByText(container, '上一页').disabled, true);

  await act(async () => {
    buttonByText(container, '下一页').click();
  });
  assert.equal(rows().length, 6);
  assert.equal(rows()[0]?.textContent?.includes('短剧项目 106'), true);
  assert.match(container.querySelector('.jx-project-pager')?.textContent ?? '', /第 7–12 个 · 共 14 个/);

  await act(async () => {
    buttonByText(container, '下一页').click();
  });
  assert.equal(rows().length, 2);
  assert.match(container.querySelector('.jx-project-pager')?.textContent ?? '', /第 13–14 个 · 共 14 个/);
  assert.equal(buttonByText(container, '下一页').disabled, true);

  await act(async () => {
    rows()[0]!.click();
  });
  assert.equal(calls.at(-1), 'handleSelectProject');
  assert.deepEqual(args.at(-1), [112]);
  await act(async () => root.unmount());
});

test('设置区组件：载入制作工程显示当前工程状态与恢复工程入口', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const withRestored = {
    ...view(['剧本甲.txt']),
    restored: [
      { path: 'D:/tmp/restore-1', projectId: 7, name: '测试项目', restoredRevision: 'rev-1' },
      { path: 'D:/tmp/restore-2', projectId: 8, name: '另一个项目', restoredRevision: 'rev-2' }
    ],
    recent: []
  } as StudioViewSnapshot;
  const { props, calls, args } = makeProps({ view: withRestored });
  await act(async () => {
    root.render(React.createElement(SetupSection, props));
  });
  const source = container.querySelector('.jx-setup-source')!;
  assert.match(source.textContent ?? '', /已载入工程/);
  assert.match(source.querySelector('.jx-workspace-status')?.textContent ?? '', /D:\/tmp\/demo/);
  assert.equal(source.querySelectorAll('.jx-restored').length, 2);
  assert.match(source.querySelector('.jx-restored')?.textContent ?? '', /#7 · 测试项目/);
  await act(async () => {
    (source.querySelector('.jx-restored') as HTMLButtonElement).click();
  });
  assert.equal(calls.at(-1), 'loadWorkspaceFolder');
  assert.deepEqual(args.at(-1), ['D:/tmp/restore-1']);
  assert.equal(buttonByText(container, '载入').className.includes('jx-btn-primary'), true);
  await act(async () => root.unmount());
});

test('设置区组件：国内模板 v6 显示音节/动作计时与最少分段规则', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { props } = makeProps({
    templateId: 'realistic-cn-vertical',
    currentTemplate: {
      id: 'realistic-cn-vertical',
      name: 'AI国内仿真人',
      version: 6,
      aspectRatio: '9:16',
      description: '',
      body: 'v4'
    }
  });
  await act(async () => {
    root.render(React.createElement(SetupSection, props));
  });
  const rhythm = container.querySelector('.jx-rhythm-auto')?.textContent ?? '';
  assert.match(rhythm, /4 音节\/秒/);
  assert.match(rhythm, /情绪\/心声 3\.5–3\.8/);
  assert.match(rhythm, /当前单段上限约 42 秒/);
  assert.match(rhythm, /△\/▲ 行按动作自然表演/);
  await act(async () => root.unmount());
});
