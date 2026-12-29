import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { VideoJobs } from '../../src/client/VideoJobs.tsx';
import { labels, type Translate } from '../../src/client/translations.ts';

const t = ((key: keyof typeof labels) => key) as Translate;

function job(over: Record<string, unknown>) {
  return {
    requestId: Math.random().toString(36).slice(2),
    ownerScope: 'o1',
    projectId: 7,
    snippetId: 1,
    snippetName: '第1集',
    shotId: '1-1.1',
    episode: 1,
    segmentNo: 1,
    scene: '1-1',
    lineage: 'L1',
    modelCode: 'happywan-mv',
    duration: 14,
    status: 'rejected',
    createdAt: 1,
    updatedAt: 1,
    ...over
  } as never;
}

test('任务回执：同一镜头同一版本重试成功后，旧失败不再计入失败', async (ctx) => {
  const dom = installDom();
  ctx.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  const rows = [
    {
      id: '1-1.1',
      lineage: 'L1',
      references: [],
      issues: [],
      modelCode: 'happywan-mv',
      duration: 14,
      prompt: 'p',
      source: 's'
    }
  ] as never as Parameters<typeof VideoJobs>[0]['rows'];
  const jobs = [
    job({ requestId: 'r-old', status: 'rejected', createdAt: 100, error: '请求频繁,请稍后重试' }),
    job({
      requestId: 'r-new',
      status: 'succeeded',
      createdAt: 200,
      taskId: '5817',
      videoUrl: 'https://qcdn-ai.lingjudongman.com/a.mp4'
    })
  ];
  const props = {
    dirty: false,
    pollState: 'idle',
    jobs,
    rows,
    busy: false,
    retryCount: 0,
    onRetry: () => undefined,
    onSync: () => undefined,
    onReconcile: () => undefined,
    onDownload: () => undefined,
    outputDir: '匠序/成片与尾帧',
    auto: false,
    setAuto: () => undefined,
    autoTail: true,
    setAutoTail: () => undefined,
    pollError: '',
    lastCheck: '',
    report: null,
    t,
    lang: 'zh' as const
  };
  await act(async () => {
    root.render(React.createElement(VideoJobs, props));
  });
  const chips = [...container.querySelectorAll('.jx-jobs-groups button')];
  const countOf = (label: string) => {
    const chip = chips.find((c) => c.textContent?.includes(label));
    return chip?.querySelector('b')?.textContent;
  };
  assert.equal(countOf('失败 / 未受理'), '0');
  assert.equal(countOf('已重试成功'), '1');
  assert.equal(countOf('succeeded'), '1');
  assert.match(container.textContent ?? '', /已被后续成功替代/);
  await act(async () => root.unmount());
});
