import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { usePanelNavigation, type UsePanelNavigationOptions } from '../../src/client/usePanelNavigation.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { Page } from '../../src/client/Director.tsx';
import type { ShotPlan } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

const rows = [{ id: '1-1' }, { id: '1-2' }] as unknown as ShotPlan[];

function harness() {
  const out = {
    page: 'board' as Page,
    error: '',
    message: '',
    editOpen: false,
    dirty: false,
    review: false,
    activeIdx: 0,
    draft: 'draft',
    scope: 'all' as 'shot' | 'scene' | 'episode' | 'all'
  };
  let clears = 0;
  let proposals = 0;
  let previews = 0;
  let reveals = 0;
  let scrolls = 0;
  const panelRef = {
    current: {
      scrollTo: () => {
        scrolls++;
      }
    }
  } as unknown as React.RefObject<HTMLDivElement>;
  const options: UsePanelNavigationOptions = {
    page: out.page,
    setPage: (v) => {
      out.page = typeof v === 'function' ? v(out.page) : v;
    },
    dirty: false,
    hasQuote: false,
    hasProposal: false,
    busy: false,
    rows,
    t,
    setError: (v) => {
      out.error = String(v);
    },
    setMessage: (v) => {
      out.message = String(v);
    },
    setEditOpen: (v) => {
      out.editOpen = typeof v === 'function' ? v(out.editOpen) : v;
    },
    setDirty: (v) => {
      out.dirty = typeof v === 'function' ? v(out.dirty) : v;
    },
    setReview: (v) => {
      out.review = typeof v === 'function' ? v(out.review) : v;
    },
    setActiveIdx: (v) => {
      out.activeIdx = typeof v === 'function' ? v(out.activeIdx) : v;
    },
    setDraftText: (v) => {
      out.draft = typeof v === 'function' ? v(out.draft) : v;
    },
    setScope: (v) => {
      out.scope = typeof v === 'function' ? v(out.scope) : v;
    },
    revealShot: () => {
      reveals++;
    },
    cancelPreview: () => {
      previews++;
    },
    clearQuote: () => {
      clears++;
    },
    clearProposal: () => {
      proposals++;
    },
    panelRef
  };
  return {
    options,
    out,
    counts: () => ({ clears, proposals, previews, reveals, scrolls })
  };
}

function renderHook(options: UsePanelNavigationOptions) {
  const dom = installDom();
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  let api!: ReturnType<typeof usePanelNavigation>;
  function Probe() {
    api = usePanelNavigation(options);
    return null;
  }
  return { dom, root, getApi: () => api, Probe };
}

test('面板导航 hook：带报价和待确认预览离开页面时清空提示并跳转', async (ctx) => {
  const h = harness();
  const options: UsePanelNavigationOptions = { ...h.options, hasQuote: true, hasProposal: true };
  const r = renderHook(options);
  ctx.after(() => r.dom.window.close());
  await act(async () => {
    r.root.render(React.createElement(r.Probe));
  });
  await act(async () => {
    r.getApi().go('production');
  });
  assert.equal(h.out.page, 'production');
  assert.equal(h.out.error, 'quoteStale');
  assert.equal(h.counts().clears, 1);
  assert.equal(h.counts().proposals, 1);
  assert.equal(h.counts().previews, 1);
  assert.equal(h.counts().scrolls, 1);
  await act(async () => r.root.unmount());
});

test('面板导航 hook：脏状态切换镜头被拒绝，切换镜头会重置编辑状态', async (ctx) => {
  const h = harness();
  const r = renderHook({ ...h.options, dirty: true });
  ctx.after(() => r.dom.window.close());
  await act(async () => {
    r.root.render(React.createElement(r.Probe));
  });
  assert.equal(r.getApi().chooseShot(1), false);
  assert.equal(h.out.editOpen, true);
  assert.equal(h.out.error, 'switchUnsaved');
  assert.equal(h.out.activeIdx, 0);
  await act(async () => r.root.unmount());

  const clean = harness();
  const r2 = renderHook(clean.options);
  await act(async () => {
    r2.root.render(React.createElement(r2.Probe));
  });
  assert.equal(r2.getApi().chooseShot(1), true);
  assert.equal(clean.out.activeIdx, 1);
  assert.equal(clean.out.editOpen, false);
  assert.equal(clean.out.draft, '');
  assert.equal(clean.out.scope, 'shot');
  assert.equal(clean.counts().reveals, 1);
  // Out-of-range index is ignored.
  assert.equal(r2.getApi().chooseShot(5), false);
  assert.equal(clean.out.activeIdx, 1);
  await act(async () => r2.root.unmount());
});

test('面板导航 hook：标记脏状态与切换审看清除报价和提示', async (ctx) => {
  const h = harness();
  const r = renderHook(h.options);
  ctx.after(() => r.dom.window.close());
  await act(async () => {
    r.root.render(React.createElement(r.Probe));
  });
  await act(async () => {
    r.getApi().markDirty();
  });
  assert.equal(h.out.dirty, true);
  assert.equal(h.out.draft, '');
  assert.equal(h.out.message, '');
  assert.equal(h.counts().clears, 1);
  await act(async () => {
    r.getApi().toggleReview(true);
  });
  assert.equal(h.out.review, true);
  assert.equal(h.out.page, 'board');
  assert.equal(h.counts().clears, 2);
  await act(async () => r.root.unmount());
});
