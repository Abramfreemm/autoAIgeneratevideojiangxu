import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { useArchiveBrowser, type UseArchiveBrowserOptions } from '../../src/client/useArchiveBrowser.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { StudioViewSnapshot } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function view(scripts: string[], planShots = 1): StudioViewSnapshot {
  return {
    workspaceRoot: 'D:/tmp/demo',
    scripts,
    plan: planShots ? { revision: 'r1', shots: Array.from({ length: planShots }, () => ({})) } : null,
    connection: { accountKey: 'a', server: 'production', status: 'connected' },
    jobs: [],
    templates: [],
    models: [],
    options: {}
  } as unknown as StudioViewSnapshot;
}

test('存档浏览 hook：打开历史工程会先核对目录，再载入并落到对应页面', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  dom.window.confirm = () => true;
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const calls: string[] = [];
  const pages: string[] = [];
  const messages: string[] = [];
  const scripts: string[] = [];
  const options: UseArchiveBrowserOptions = {
    call: async (payload) => {
      calls.push(`call:${payload.action}`);
      return {
        total: 1,
        offset: 0,
        entries: [{ id: 'e1', kind: 'current', root: 'D:/saved', revision: 'r1' }],
        more: false,
        unreadable: 0
      };
    },
    invoke: async (action, args) => {
      calls.push(`invoke:${action}`);
      return action === 'pick_folder' ? { path: 'D:/picked' } : {};
    },
    view: view(['剧本甲.txt']),
    lang: 'zh',
    t,
    busy: false,
    dirty: false,
    configChanged: true,
    refresh: async (targetPath) => {
      calls.push(`refresh:${targetPath ?? ''}`);
      return view(['剧本甲.txt']);
    },
    setScript: (v) => {
      if (typeof v === 'function') return;
      scripts.push(v);
    },
    go: (target) => {
      calls.push(`go:${target}`);
    },
    runAction: (task) => {
      void task;
    },
    setPage: (value) => {
      if (typeof value === 'function') return;
      pages.push(value);
    },
    setMessage: (value) => {
      if (typeof value === 'function') return;
      messages.push(String(value));
    },
    panelRef: React.createRef<HTMLDivElement>()
  };
  let api!: ReturnType<typeof useArchiveBrowser>;
  function Probe() {
    api = useArchiveBrowser(options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });

  // setup fixes script only when it exists in the current folder.
  await act(async () => {
    api.setup('不存在.txt');
  });
  assert.equal(scripts.length, 0);
  assert.equal(calls.at(-1), 'go:setup');
  await act(async () => {
    api.setup('剧本甲.txt');
  });
  assert.deepEqual(scripts, ['剧本甲.txt']);

  await act(async () => {
    api.open({ id: 'e1', kind: 'current', root: 'D:/saved', revision: 'r1' } as never);
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.ok(calls.includes('call:archive'));
  assert.ok(calls.includes('refresh:D:/saved'));
  assert.equal(pages.at(-1), 'board');
  assert.equal(api.openingEntry, false);

  await act(async () => {
    api.pick();
    await Promise.resolve();
  });
  assert.ok(calls.includes('invoke:pick_folder'));
  assert.ok(calls.includes('refresh:D:/picked'));
  assert.equal(pages.at(-1), 'archive');

  await act(async () => root.unmount());
});

test('存档浏览 hook：dirty 或 busy 时打开历史工程不发起请求', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const calls: string[] = [];
  const options: UseArchiveBrowserOptions = {
    call: async () => {
      calls.push('call');
      return { total: 0, offset: 0, entries: [], more: false, unreadable: 0 };
    },
    invoke: async () => {
      calls.push('invoke');
      return {};
    },
    view: view([]),
    lang: 'en',
    t,
    busy: true,
    dirty: false,
    configChanged: false,
    refresh: async () => undefined,
    setScript: () => undefined,
    go: () => undefined,
    runAction: (task) => {
      void task;
    },
    setPage: () => undefined,
    setMessage: () => undefined,
    panelRef: React.createRef<HTMLDivElement>()
  };
  let api!: ReturnType<typeof useArchiveBrowser>;
  function Probe() {
    api = useArchiveBrowser(options);
    return null;
  }
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await act(async () => {
    api.open({ id: 'e1', kind: 'current', root: 'D:/saved', revision: 'r1' } as never);
    await Promise.resolve();
  });
  assert.equal(calls.length, 0);
  await act(async () => root.unmount());
});
