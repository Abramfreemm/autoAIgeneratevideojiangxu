import * as React from 'react';
import type { ProjectPlan, VideoJobRecord } from '../shared/types.ts';
import {
  MAX_BATCH_LIMIT,
  editQueue,
  planQueue,
  queueStep,
  queueStorageKey,
  readQueue,
  serializeQueue,
  storedQueue,
  type QueueChange,
  type QueueRow,
  type QueueRun
} from '../core/production-queue.ts';

export interface ProductionQueueProps {
  plan: ProjectPlan;
  jobs: VideoJobRecord[];
  checked: Set<string>;
  /** Parent blocks selection while busy, quoting, editing, reconfiguring, or on another tab. */
  disabled: boolean;
  onSelect: (ids: Set<string>) => void;
  lang: 'zh' | 'en';
}

const h = React.createElement;
// The main panel and the kept-mounted sidebar share a document; 'storage' only notifies other documents.
const queueListeners = new Set<(key: string) => void>();

export function ProductionQueue(props: ProductionQueueProps) {
  // Remount before rendering a different project. No effect can save A's queue under B's key.
  const storageKey = React.useMemo(() => queueStorageKey(props.plan), [props.plan]);
  return h(ScopedQueue, { ...props, key: storageKey, storageKey });
}

function load(storageKey: string) {
  try {
    return { queue: storedQueue(window.localStorage, storageKey), temporary: false };
  } catch {
    return { queue: readQueue(null), temporary: true };
  }
}

type PauseReason = 'manual' | 'version' | 'complete' | 'changed' | 'external' | 'paused' | '';

function ScopedQueue({
  storageKey,
  plan,
  jobs,
  checked,
  disabled,
  onSelect,
  lang
}: ProductionQueueProps & { storageKey: string }) {
  const t = (zh: string, en: string) => (lang === 'zh' ? zh : en);
  const [{ queue, temporary }, setStore] = React.useState(() => load(storageKey));
  const [run, setRun] = React.useState<QueueRun | null>(null);
  const [reason, setReason] = React.useState<PauseReason>('');
  const [shown, setShown] = React.useState(20);
  const [visible, setVisible] = React.useState(() => typeof document !== 'undefined' && !document.hidden);
  const panel = React.useRef<HTMLElement>(null);
  const report = React.useMemo(() => planQueue(plan, jobs, queue), [plan, jobs, queue]);
  const { rows, next, counts } = report;
  const queued = React.useMemo(() => new Set(queue.ids), [queue.ids]);
  const selected = checked.size > 0 && next.length === checked.size && next.every((id) => checked.has(id));
  const manual = !run && checked.size > 0 && !selected;
  const finished = rows.length > 0 && counts.done === rows.length;
  const canPrepare = !disabled && next.length > 0 && !selected;
  const canStart = !disabled && !manual && rows.length > 0 && !finished;

  function pause(why: PauseReason) {
    setRun(null);
    setReason(why);
  }

  const reload = React.useCallback(
    (key: string | null) => {
      if (key !== null && key !== storageKey) return;
      const snapshot = load(storageKey);
      if (!snapshot.temporary) setStore(snapshot);
      setRun(null);
      setReason('external');
    },
    [storageKey]
  );
  React.useEffect(() => {
    const sync = (event: StorageEvent) => reload(event.key);
    queueListeners.add(reload);
    window.addEventListener('storage', sync);
    return () => {
      queueListeners.delete(reload);
      window.removeEventListener('storage', sync);
    };
  }, [reload]);

  function edit(change: QueueChange) {
    const updated = editQueue(queue, change);
    pause(run ? 'changed' : '');
    let temporary = false;
    try {
      window.localStorage.setItem(storageKey, serializeQueue(updated));
    } catch {
      temporary = true;
    }
    setStore({ queue: updated, temporary });
    if (!temporary) for (const listener of queueListeners) if (listener !== reload) listener(storageKey);
  }

  React.useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    update();
    return () => document.removeEventListener('visibilitychange', update);
  }, []);

  // Selection is the only output. A new callback from StudioPanel is not a new poll or a new batch.
  const select = React.useRef(onSelect);
  React.useLayoutEffect(() => {
    select.current = onSelect;
  }, [onSelect]);
  React.useEffect(() => {
    if (!run) return;
    const onScreen = visible && !document.hidden && Boolean(panel.current?.getClientRects().length);
    const step = queueStep(run, report, checked, disabled, onScreen);
    if (step === 'wait') return;
    if (step !== 'select') {
      pause(step);
      return;
    }
    const ids = new Set(report.next);
    setRun({ revision: report.revision, expected: ids });
    select.current(ids);
  }, [run, report, checked, disabled, visible]);

  function toggle() {
    if (run) {
      pause('paused');
      return;
    }
    if (!canStart) return;
    setReason('');
    setRun({ revision: plan.revision, expected: new Set(checked) });
  }

  function choose(ids: string[]) {
    if (disabled || !ids.length) return;
    pause(run ? 'manual' : '');
    onSelect(new Set(ids));
  }

  function describe(row: QueueRow) {
    const prev = row.previous ?? t('前段', 'predecessor');
    switch (row.status) {
      case 'ready':
        return t('可勾选', 'Ready');
      case 'done':
        return t('当前版已成功', 'Current version complete');
      case 'running':
        return t('准备中或已受理，等待回执', 'Preparing or in progress; waiting for receipt');
      case 'failed':
        return t('失败或未受理，请人工核对', 'Failed or rejected; review manually');
      case 'unknown':
        return t('请先核对任务，勿重复提交', 'Check the receipt. Do not resubmit');
      case 'model':
        return t('无可用模型，请调整后重排', 'Select a compatible model and rebuild');
      case 'error':
        return t('请解决镜头或参考图错误', 'Resolve shot or reference errors');
      case 'previous':
        return t(`等待 ${prev} 当前版成功`, `Waiting for the current version of ${prev}`);
      case 'tail':
        return t(`${prev} 成功后请手动提取续接尾帧`, `After ${prev} succeeds, extract its final frame manually`);
      case 'outside':
        return t('不在当前镜头表，保留但不选', 'Outside this plan; kept but not selected');
    }
  }

  const button = (text: string, fn: () => void, off: boolean, primary = false, label?: string) =>
    h(
      'button',
      {
        type: 'button',
        className: primary ? 'jx-btn jx-btn-primary' : 'jx-btn',
        disabled: off,
        onClick: fn,
        'aria-label': label
      },
      text
    );
  const notices: Record<PauseReason, string> = {
    manual: t('勾选已更改，自动勾选已暂停。', 'Selection changed. Auto-select paused.'),
    version: t(
      '编排版本已变化，已暂停。请复核队列和已选镜头。',
      'Plan changed. Auto-select paused. Review the queue and selection.'
    ),
    complete: t('当前队列已全部成功。', 'All queued shots succeeded.'),
    changed: t('队列或上限已变更，自动勾选已暂停。', 'Queue or limit changed. Auto-select paused.'),
    external: t(
      '其他面板更新了队列，自动勾选已暂停。请复核已选镜头。',
      'Queue changed in another view. Auto-select paused. Review the selection.'
    ),
    paused: t('已暂停，不影响已提交任务。', 'Paused. Submitted jobs are unaffected.'),
    '': ''
  };
  const status = run
    ? disabled || !visible
      ? t('自动勾选暂挂', 'Auto-select on hold')
      : t('自动勾选中', 'Auto-select on')
    : t('已暂停', 'Paused');
  const title = t('分镜生产队列', 'Production queue');
  const categories = [
    ['ready', t('可选', 'Ready')],
    ['running', t('处理中', 'Active')],
    ['done', t('成功', 'Done')],
    ['waiting', t('待解锁', 'Locked')],
    ['review', t('需核对', 'Review')]
  ] as const;
  return h(
    'section',
    { ref: panel, className: 'jx-card jx-queue-console', 'aria-label': title },
    h(
      'div',
      { className: 'jx-row jx-between jx-queue-title' },
      h('h3', { className: 'jx-label' }, `${title} · ${rows.length}`),
      h('span', { className: 'jx-badge' }, status)
    ),
    h(
      'div',
      { className: 'jx-queue-stats', 'aria-label': title },
      categories.map(([key, label]) =>
        h(
          'span',
          { key, 'data-state': key },
          h('strong', null, counts[key]),
          label,
          h('i', { 'aria-hidden': true, style: { width: `${(100 * counts[key]) / Math.max(1, rows.length)}%` } })
        )
      )
    ),
    h(
      'div',
      { className: 'jx-row' },
      button(
        t('加入已选', 'Add selection'),
        () => edit({ type: 'add', shots: plan.shots, checked }),
        disabled || !checked.size || !plan.shots.some((s) => checked.has(s.id) && !queued.has(s.id))
      ),
      button(
        t('全表加入（含依赖）', 'Add all incl. dependencies'),
        () => edit({ type: 'add', shots: plan.shots }),
        disabled || !plan.shots.some((s) => !queued.has(s.id))
      )
    ),
    h(
      'div',
      { className: 'jx-row' },
      h(
        'label',
        { className: 'jx-row' },
        t('每批上限', 'Batch size'),
        h(
          'select',
          {
            className: 'jx-select',
            style: { width: 'auto' },
            value: queue.limit,
            disabled,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
              edit({ type: 'limit', limit: Number(e.target.value) })
          },
          Array.from({ length: MAX_BATCH_LIMIT }, (_, i) => h('option', { key: i, value: i + 1 }, i + 1))
        )
      ),
      button(
        `${checked.size && !selected ? t('替换为下批', 'Replace selection') : t('勾选下批', 'Select next')} (${next.length})`,
        () => choose(next),
        !canPrepare,
        true
      ),
      button(
        run
          ? t('暂停自动', 'Pause')
          : reason
            ? t('恢复自动勾选', 'Resume auto-select')
            : t('开启自动勾选', 'Start auto-select'),
        toggle,
        !run && !canStart
      )
    ),
    h(
      'div',
      { className: 'jx-muted' },
      t(
        '自动仅在已选为空时勾选下批，不上传、核价、提交或重试。',
        'Auto-select fills an empty selection only. No uploads, quotes, submissions or retries.'
      )
    ),
    temporary &&
      h(
        'div',
        { className: 'jx-warn', role: 'status' },
        t('本地存储不可用，队列修改仅本次有效。', 'Storage unavailable. Changes last only in this view.')
      ),
    reason && h('div', { className: 'jx-muted', role: 'status' }, notices[reason]),
    manual &&
      rows.length > 0 &&
      !finished &&
      h(
        'div',
        { className: 'jx-muted' },
        t(
          '保留当前勾选。清空已选或替换为下批后可开启自动。',
          'Current selection kept. Clear it or select the next batch to enable auto-select.'
        )
      ),
    rows.length > 0 &&
      h(
        'div',
        { className: 'jx-progress jx-muted', role: 'status' },
        !next.length &&
          t('暂无可自动勾选的镜头，可展开下方列表核对原因。', 'No automatic picks. Review the list below.'),
        next.length > 0 &&
          h(
            'div',
            null,
            selected ? t('已勾选本批：', 'Selected: ') : t('下批：', 'Next: '),
            next.slice(0, 4).join(lang === 'zh' ? '、' : ', '),
            next.length > 4 && ` +${next.length - 4}`
          )
      ),
    rows.length > 0 &&
      h(
        'details',
        null,
        h('summary', null, t('查看原因与移除镜头', 'View reasons and remove shots')),
        h(
          'div',
          { className: 'jx-row', style: { marginBlock: 8 } },
          button(
            t('移除已选', 'Remove selected'),
            () => edit({ type: 'remove', ids: checked }),
            disabled || !queue.ids.some((id) => checked.has(id))
          ),
          button(
            t('清空队列', 'Clear queue'),
            () => {
              if (
                window.confirm(
                  t(
                    '仅清空本地队列，不删除任务，也不更改勾选。继续吗？',
                    'Clear the local queue? Jobs and checkboxes will not change.'
                  )
                )
              )
                edit({ type: 'clear' });
            },
            disabled
          )
        ),
        rows.slice(0, shown).map((row) =>
          h(
            'div',
            { key: row.id, className: 'jx-receipt' },
            h(
              'div',
              { className: 'jx-row' },
              h('strong', { className: 'jx-grow' }, row.id),
              row.previous && h('span', { className: 'jx-badge' }, t('续前段', 'Continues')),
              row.status === 'tail' && h('span', { className: 'jx-badge' }, t('待尾帧', 'Awaiting frame')),
              row.canRetry &&
                button(
                  t('单独勾选', 'Select only'),
                  () => choose([row.id]),
                  disabled,
                  false,
                  t(`仅勾选 ${row.id}`, `Select only ${row.id}`)
                ),
              button(
                t('移除', 'Remove'),
                () => edit({ type: 'remove', ids: new Set([row.id]) }),
                disabled,
                false,
                t(`移除 ${row.id}`, `Remove ${row.id}`)
              )
            ),
            h(
              'div',
              {
                className:
                  row.status === 'done' ? 'jx-ok' : ['ready', 'running'].includes(row.status) ? 'jx-muted' : 'jx-warn'
              },
              describe(row)
            ),
            row.issue && row.status !== 'done' && h('div', { className: 'jx-muted' }, row.issue)
          )
        ),
        rows.length > shown && button(t('更多镜头', 'Show more shots'), () => setShown((n) => n + 20), false)
      )
  );
}
