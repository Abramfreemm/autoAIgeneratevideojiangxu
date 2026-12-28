import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { buttonByText, installDom } from '../helpers/dom.ts';
import { DeliverySection, type DeliverySectionProps } from '../../src/client/DeliverySection.tsx';
import { productionState } from '../../src/client/production.ts';
import type { Translate } from '../../src/client/translations.ts';
import type { ProjectPlan, ShotPlan, StudioViewSnapshot, VideoJobRecord } from '../../src/shared/types.ts';

const t = ((key: keyof typeof import('../../src/client/translations.ts').labels) => key) as Translate;

function makeJob(overrides: Partial<VideoJobRecord> = {}): VideoJobRecord {
  return {
    requestId: 'req-1',
    ownerScope: 'owner',
    projectId: 7,
    snippetId: 1,
    snippetName: '片段甲',
    shotId: '1-1',
    episode: 1,
    segmentNo: 1,
    scene: '场',
    lineage: 'l1',
    fingerprint: 'f1',
    modelCode: 'm1',
    duration: 5,
    prompt: 'p',
    referenceUrls: [],
    status: 'succeeded',
    costPoints: 10,
    videoUrl: 'https://qcdn-ai.lingjudongman.com/a.mp4',
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  } as VideoJobRecord;
}

const shot = {
  id: '1-1',
  lineage: 'l1',
  references: [],
  modelCode: 'm1',
  duration: 5,
  prompt: 'p',
  issues: [],
  positions: {}
} as unknown as ShotPlan;

function makeProps(overrides: Partial<DeliverySectionProps> = {}) {
  const calls: string[] = [];
  const view = {
    workspaceRoot: 'D:/w',
    jobs: [] as VideoJobRecord[],
    connection: { status: 'connected' }
  } as unknown as StudioViewSnapshot;
  const props: DeliverySectionProps = {
    t,
    lang: 'zh',
    action: (text, fn, disabled = false) =>
      React.createElement('button', { type: 'button', disabled, onClick: fn }, text),
    go: (target) => calls.push(`go:${target}`),
    plan: null,
    rows: [],
    busy: false,
    dirty: false,
    historical: false,
    connected: true,
    pending: false,
    visible: true,
    quote: null,
    autoCheck: true,
    autoTail: true,
    setAutoTail: () => undefined,
    setAutoCheck: (v) => calls.push(`auto:${String(v)}`),
    jobReport: null,
    pollError: '',
    lastCheck: '',
    outputDirInput: '匠序/成片与尾帧',
    state: productionState([], []),
    view,
    changeSelection: (next) => calls.push(`selection:${[...next].join(',')}`),
    chooseShot: (idx) => {
      calls.push(`shot:${idx}`);
      return true;
    },
    handleSync: async (extract) => {
      calls.push(`sync:${extract}`);
    },
    download: async (ids) => {
      calls.push(`download:${ids.join(',')}`);
    },
    section: (page) => ({ className: 'jx-section', hidden: false, 'aria-label': page })
  };
  return { props: { ...props, ...overrides }, calls };
}

test('成片区组件：无回执时显示空态并可返回镜头表', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const { props, calls } = makeProps();
  await act(async () => {
    root.render(React.createElement(DeliverySection, props));
  });
  assert.match(container.textContent ?? '', /emptyJobs/);
  await act(async () => {
    buttonByText(container, 'goBoard').click();
  });
  assert.deepEqual(calls, ['go:board']);
  await act(async () => root.unmount());
});

test('成片区组件：有回执时可同步、下载与切换自动核对', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const jobs = [makeJob()];
  const rows = [shot];
  const view = {
    workspaceRoot: 'D:/w',
    jobs,
    connection: { status: 'connected' }
  } as unknown as StudioViewSnapshot;
  const plan = { revision: 'r1', shots: rows } as unknown as ProjectPlan;
  const { props, calls } = makeProps({
    view,
    rows,
    plan,
    state: productionState(rows, jobs)
  });
  await act(async () => {
    root.render(React.createElement(DeliverySection, props));
  });
  assert.match(container.textContent ?? '', /1-1/);

  await act(async () => {
    buttonByText(container, 'sync').click();
  });
  assert.deepEqual(calls, ['sync:false']);

  await act(async () => {
    (container.querySelector('button[aria-label="download 1-1"]') as HTMLButtonElement).click();
  });
  assert.deepEqual(calls, ['sync:false', 'download:req-1']);

  const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
  await act(async () => {
    checkbox.click();
  });
  assert.equal(calls.at(-1), 'auto:false');
  await act(async () => root.unmount());
});
