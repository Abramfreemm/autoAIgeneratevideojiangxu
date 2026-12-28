import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { buttonByText, installDom } from '../helpers/dom.ts';
import { ProductionSection, type ProductionSectionProps } from '../../src/client/ProductionSection.tsx';
import { productionState } from '../../src/client/production.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { BatchQuote, ProjectPlan, StudioViewSnapshot } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function fakeView(plan: ProjectPlan | null): StudioViewSnapshot {
  return {
    workspaceRoot: 'D:/tmp/demo',
    selectedProject: { id: 7, name: '测试项目' },
    plan,
    jobs: [],
    scripts: [],
    templates: [],
    models: [],
    options: {}
  } as unknown as StudioViewSnapshot;
}

function baseProps(plan: ProjectPlan | null): ProductionSectionProps {
  return {
    t,
    lang: 'zh',
    visible: true,
    page: 'production',
    review: false,
    go: () => undefined,
    select: () => undefined,
    checked: new Set<string>(),
    setChecked: () => undefined,
    quote: null,
    setQuote: () => undefined,
    jobReport: null,
    state: productionState(plan?.shots ?? [], []),
    rows: plan?.shots ?? [],
    plan,
    view: fakeView(plan),
    busy: false,
    dirty: false,
    historical: false,
    configChanged: false,
    connected: true,
    action: (text, fn, disabled = false) =>
      React.createElement('button', { type: 'button', disabled, onClick: fn }, text),
    runAction: () => undefined,
    handleSelectUnlockedNextShots: () => undefined,
    handleQuote: async () => undefined,
    handleSubmit: async () => undefined,
    budgetEl: React.createRef<HTMLInputElement>(),
    quoteRef: React.createRef<HTMLDivElement>(),
    autoProduction: {
      active: false,
      paused: false,
      finished: false,
      phase: 'idle',
      message: '',
      error: '',
      budgetLimit: 0,
      spent: 0,
      batchLimit: 20,
      batchBudgetLimit: 4000,
      submitted: 0,
      failed: 0
    },
    startAutoProduction: () => undefined,
    pauseAutoProduction: () => undefined,
    section: (page) => ({ className: 'jx-section', hidden: false, 'aria-label': page })
  };
}

const quote = {
  project: { id: 7, name: '测试项目' },
  items: [{ shotId: '1-1', modelName: '模型甲', duration: 5, costPoints: 10 }],
  totalPoints: 10,
  skippedCount: 0,
  token: 'tok-1'
} as unknown as BatchQuote;

const plan = {
  mode: 'workbench',
  shots: [{ id: '1-1', issues: [], references: [], previousShotId: undefined }],
  selectedProject: { id: 7, name: '测试项目' },
  revision: 'r1'
} as unknown as ProjectPlan;

test('生产区组件：确认扣费、取消报价与禁用状态', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  let submitted = 0;
  let cleared = 0;
  let quoted = 0;
  const props: ProductionSectionProps = {
    ...baseProps(plan),
    quote,
    setQuote: (value) => {
      if (typeof value === 'function') value(quote);
      if (value === null) cleared++;
    },
    handleSubmit: async () => {
      submitted++;
    },
    handleQuote: async () => {
      quoted++;
    }
  };
  await act(async () => {
    root.render(React.createElement(ProductionSection, props));
  });
  await act(async () => {
    buttonByText(container, '确认扣费并生成 1 段').click();
  });
  assert.equal(submitted, 1);
  await act(async () => {
    buttonByText(container, '取消').click();
  });
  assert.equal(cleared, 1);

  // Dirty state disables submission and selection shortcuts.
  await act(async () => {
    root.render(React.createElement(ProductionSection, { ...props, dirty: true }));
  });
  assert.equal(buttonByText(container, '确认扣费并生成 1 段').disabled, true);
  assert.equal(buttonByText(container, 'trial').disabled, true);

  // Quote button needs at least one checked shot.
  await act(async () => {
    root.render(
      React.createElement(ProductionSection, { ...props, quote: null, dirty: false, checked: new Set<string>() })
    );
  });
  assert.equal(buttonByText(container, '上传所选并核算积分').disabled, true);
  await act(async () => {
    root.render(
      React.createElement(ProductionSection, { ...props, quote: null, dirty: false, checked: new Set<string>(['1-1']) })
    );
  });
  await act(async () => {
    buttonByText(container, '上传所选并核算积分').click();
  });
  assert.equal(quoted, 1);

  await act(async () => root.unmount());
});
