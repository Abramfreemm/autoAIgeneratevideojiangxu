import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { ShotBrowser } from '../../src/client/ShotBrowser.tsx';

const shotBase = {
  episode: 1,
  duration: 3,
  heading: '1-1 里屋 夜',
  place: '里屋',
  timeOfDay: '夜',
  source: '△ 陆川醒来。',
  beats: [],
  references: [],
  positions: {},
  voiceOnly: [],
  modelCode: 'happywan-mv',
  lineage: 'l1'
};

test('镜头索引：待尾帧状态、续前段标识与可点击的状态概览', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const rows = [
    { ...shotBase, id: '1-1.1', segmentNo: 1, issues: [] },
    {
      ...shotBase,
      id: '1-1.2',
      segmentNo: 2,
      lineage: 'l2',
      previousShotId: '1-1.1',
      previousLineage: 'l1',
      issues: [
        {
          code: 'WAITING_TAIL_FRAME',
          severity: 'error',
          message: '等待 1-1.1 的成片尾帧：请先生成前段并执行“核对任务”→“提取续接尾帧并上传”后重新编排'
        }
      ],
      references: [
        {
          slotKey: '尾帧·1-1.1',
          kind: 'tail_frame',
          name: '1-1.1 尾帧',
          label: '尾帧·1-1.1',
          source: 'tail_frame',
          refKey: '',
          confidence: 'missing',
          choices: [],
          locked: true
        }
      ]
    }
  ] as never as Parameters<typeof ShotBrowser>[0]['rows'];
  await act(async () => {
    root.render(
      React.createElement(ShotBrowser, {
        rows,
        catalog: [],
        activeIdx: 0,
        checked: new Set<string>(),
        jobs: [],
        onPick: () => true,
        onOpen: () => undefined,
        disabled: false,
        lang: 'zh'
      })
    );
  });

  const badges = [...container.querySelectorAll('.jx-shot-flags [data-status]')];
  const tail = badges.find((b) => b.getAttribute('data-status') === 'tail');
  assert.ok(tail, 'tail status badge is rendered');
  assert.equal(tail!.textContent, '待尾帧');
  assert.match(tail!.getAttribute('title') ?? '', /等待 1-1\.1 的成片尾帧/);

  const continuation = container.querySelector('.jx-shot-cont');
  assert.ok(continuation, 'continuation marker is rendered for shots with a previous shot');
  assert.equal(continuation!.textContent, '续前段');

  const help = container.querySelector('.jx-shot-help');
  assert.match(help?.textContent ?? '', /同场多段按顺序生成/);
  assert.match(help?.textContent ?? '', /提取续接尾帧并上传/);

  const summary = [...container.querySelectorAll('.jx-shot-summary-item')];
  const tailSummary = summary.find((b) => b.getAttribute('data-status') === 'tail');
  assert.ok(tailSummary, 'tail count is offered in the status overview');
  assert.match(tailSummary!.textContent ?? '', /待尾帧1/);
  assert.equal(container.querySelectorAll('.jx-shot-row').length, 2);

  await act(async () => {
    (tailSummary as HTMLButtonElement).click();
  });
  assert.equal(container.querySelectorAll('.jx-shot-row').length, 1);
  assert.equal(tailSummary!.getAttribute('aria-pressed'), 'true');
  assert.match(container.querySelector('.jx-shot-row')?.textContent ?? '', /1-1\.2/);
  await act(async () => root.unmount());
});
