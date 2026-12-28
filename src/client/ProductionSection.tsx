/* @jsxRuntime classic */
import * as React from 'react';
import type { BatchQuote, ProjectPlan, ShotPlan, StudioViewSnapshot } from '../shared/types.ts';
import { Glyph, type Page } from './Director.tsx';
import { ProductionQueue } from './ProductionQueue.tsx';
import { nextShotsPerScene, productionState } from './production.ts';
import type { JobReport } from './VideoJobs.tsx';
import type { Translate } from './translations.ts';
import type { AutoProductionState } from './useProductionFlow.ts';

export interface ProductionSectionProps {
  t: Translate;
  lang: 'zh' | 'en';
  visible: boolean;
  page: Page;
  review: boolean;
  go: (target: Page) => void;
  select: (mode: 'trial' | 'all' | 'none') => void;
  checked: Set<string>;
  setChecked: React.Dispatch<React.SetStateAction<Set<string>>>;
  quote: BatchQuote | null;
  setQuote: React.Dispatch<React.SetStateAction<BatchQuote | null>>;
  jobReport: JobReport | null;
  state: ReturnType<typeof productionState>;
  rows: ShotPlan[];
  plan: ProjectPlan | null;
  view: StudioViewSnapshot;
  busy: boolean;
  dirty: boolean;
  historical: boolean;
  configChanged: boolean;
  connected: boolean;
  action: (text: string, fn: () => void, disabled?: boolean) => React.ReactElement;
  runAction: (task: Promise<unknown>) => void;
  handleSelectUnlockedNextShots: () => void;
  handleQuote: () => Promise<unknown>;
  handleSubmit: () => Promise<unknown>;
  budgetEl: React.RefObject<HTMLInputElement>;
  quoteRef: React.RefObject<HTMLDivElement>;
  autoProduction: AutoProductionState;
  startAutoProduction: (budgetLimit: number, batchLimit: number, batchBudgetLimit: number) => void;
  pauseAutoProduction: () => void;
  section: (page: Page) => { className: string; hidden: boolean; 'aria-label': string };
}

const h = React.createElement;

/**
 * Batch selection, authorization and quote confirmation. No network call happens
 * here by itself: every quote or submission is started by an explicit click.
 */
export function ProductionSection(props: ProductionSectionProps) {
  const {
    t,
    lang,
    visible,
    page,
    review,
    go,
    select,
    checked,
    setChecked,
    quote,
    setQuote,
    jobReport,
    state,
    rows,
    plan,
    view,
    busy,
    dirty,
    historical,
    configChanged,
    connected,
    action,
    runAction,
    handleSelectUnlockedNextShots,
    handleQuote,
    handleSubmit,
    budgetEl,
    quoteRef,
    autoProduction,
    startAutoProduction,
    pauseAutoProduction,
    section
  } = props;
  const autoActive = autoProduction.active;
  const [autoBudget, setAutoBudget] = React.useState(() => autoProduction.budgetLimit || 0);
  const [autoBatch, setAutoBatch] = React.useState(() => autoProduction.batchLimit || 20);
  const [autoBatchBudget, setAutoBatchBudget] = React.useState(() => autoProduction.batchBudgetLimit || 4000);
  const perScene = plan ? nextShotsPerScene(rows, state.eligible) : [];
  const waitingTail = rows.filter((r) => r.issues.some((i) => i.code === 'WAITING_TAIL_FRAME')).length;
  return h(
    'section',
    section('production'),
    jobReport &&
      jobReport.errors.length > 0 &&
      h(
        'section',
        { className: 'jx-note jx-warn jx-batch-error', role: 'alert' },
        h('strong', null, jobReport.summary),
        jobReport.errors.map((err, i) => h('div', { key: i }, err)),
        action(t('checkLater') + ' →', () => go('delivery'))
      ),
    plan &&
      h(
        'div',
        { className: 'jx-card jx-batch' },
        h('h3', { className: 'jx-label' }, h(Glyph, { name: 'board' }), t('queueScope')),
        h(
          'div',
          { className: 'jx-row jx-batch-picks' },
          action(t('trial'), () => select('trial'), dirty || autoActive || !state.available.length),
          action(`全选可生成 (${state.available.length})`, () => select('all'), autoActive || !state.available.length),
          action(
            `勾选各场下一段 (${perScene.length})`,
            () => setChecked(new Set(perScene)),
            busy || dirty || historical || autoActive || !perScene.length
          ),
          action(t('clear'), () => select('none'), autoActive || !checked.size),
          h(
            'strong',
            { role: 'status' },
            `${t('marked')} ${checked.size} / ${rows.length}${checked.size === 1 ? ` · ${[...checked][0]}` : ''}`
          )
        ),
        h(
          'div',
          { className: 'jx-muted jx-batch-summary' },
          `可生成 ${state.available.length} 段 · 已成功 ${state.succeeded.size} 段 · 待尾帧 ${waitingTail} 段（这些段要先完成前段并提取尾帧）`
        ),
        h('div', { className: 'jx-muted' }, t('pickHint')),
        checked.size > 0 &&
          h(
            'details',
            { className: 'jx-selected-list' },
            h('summary', null, `已选镜头（${checked.size}）`),
            [...checked].map((id) =>
              h(
                'span',
                { key: id, className: 'jx-badge' },
                id,
                rows.find((r) => r.id === id)?.previousShotId ? ' · 续前段' : ''
              )
            )
          ),
        configChanged && h('div', { className: 'jx-warn' }, t('configDirty')),
        plan.mode === 'workbench' && rows.some((r) => Boolean(r.previousShotId))
          ? h(
              'div',
              { className: 'jx-warn' },
              `同场多段需按顺序生成：本计划有 ${rows.filter((r) => r.issues.some((i) => i.code === 'WAITING_TAIL_FRAME')).length} 段在等待前段尾帧。每场先生成第一段；成功后点「提取续接尾帧并上传」，按回执复核实际解锁数量。`
            )
          : null,
        plan.mode === 'workbench' && rows.some((r) => Boolean(r.previousShotId))
          ? h(
              'div',
              { className: 'jx-row jx-between' },
              h('span', { className: 'jx-muted' }, `已解锁的后续段：${state.next.length} 段`),
              h(
                'button',
                {
                  className: 'jx-btn',
                  type: 'button',
                  disabled: busy || dirty || autoActive || !state.next.length,
                  onClick: () => handleSelectUnlockedNextShots()
                },
                '替换为已解锁后续段'
              )
            )
          : null,
        action(t('goBoard'), () => go('board'))
      ),
    plan &&
      h(
        'div',
        { className: 'jx-card jx-batch jx-auto' },
        h('h3', { className: 'jx-label' }, h(Glyph, { name: 'board' }), '全自动制作（整集 / 全集）'),
        h(
          'div',
          { className: 'jx-muted' },
          '自动完成：核价 → 提交 → 轮询 → 云端截取并上传尾帧 → 解锁下一段 → 继续下一批，直到全部完成；可随时暂停。每批核价不超过每批积分上限（默认 4000），超出会自动缩减本批段数后重算；总预算为 0 时不设总额上限。'
        ),
        h(
          'div',
          { className: 'jx-row jx-batch-picks' },
          h(
            'label',
            null,
            '总预算上限（0 = 不限） ',
            h('input', {
              className: 'jx-input',
              type: 'number',
              min: 0,
              step: 100,
              value: autoBudget,
              disabled: autoActive,
              style: { width: 110 },
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAutoBudget(Number(e.currentTarget.value) || 0)
            })
          ),
          h(
            'label',
            null,
            '每批上限 ',
            h(
              'select',
              {
                className: 'jx-select',
                style: { width: 'auto' },
                value: autoBatch,
                disabled: autoActive,
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setAutoBatch(Number(e.currentTarget.value))
              },
              Array.from({ length: 20 }, (_, i) => h('option', { key: i, value: i + 1 }, i + 1))
            )
          ),
          h(
            'label',
            null,
            '每批积分上限 ',
            h('input', {
              className: 'jx-input',
              type: 'number',
              min: 1,
              step: 100,
              value: autoBatchBudget,
              disabled: autoActive,
              style: { width: 110 },
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setAutoBatchBudget(Number(e.currentTarget.value) || 0)
            })
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'jx-btn jx-btn-primary',
              disabled: busy || dirty || historical || configChanged || !connected || !view.selectedProject,
              onClick: () => {
                if (autoActive) pauseAutoProduction();
                else startAutoProduction(autoBudget, autoBatch, autoBatchBudget);
              }
            },
            autoActive
              ? '暂停全自动制作'
              : autoProduction.paused
                ? '继续全自动制作'
                : autoProduction.finished
                  ? '重新开始全自动制作'
                  : '开始全自动制作'
          )
        ),
        autoProduction.phase !== 'idle' &&
          h(
            'div',
            { className: autoProduction.error ? 'jx-warn' : 'jx-muted', role: 'status' },
            `${autoProduction.message}${autoProduction.error ? `：${autoProduction.error}` : ''} · 已提交 ${autoProduction.submitted} 段 · 已花费 ${autoProduction.spent} 积分${
              autoProduction.budgetLimit ? ` / 总预算 ${autoProduction.budgetLimit}` : ''
            }${autoProduction.batchBudgetLimit ? ` · 每批上限 ${autoProduction.batchBudgetLimit}` : ''}`
          )
      ),
    plan &&
      h(ProductionQueue, {
        plan,
        jobs: view.jobs,
        checked,
        lang,
        onSelect: setChecked,
        disabled:
          busy ||
          !!quote ||
          dirty ||
          configChanged ||
          !visible ||
          page !== 'production' ||
          review ||
          !connected ||
          !view.selectedProject ||
          historical ||
          autoActive
      }),
    plan &&
      h(
        'div',
        { className: 'jx-card jx-payment' },
        h('h3', { className: 'jx-label' }, h(Glyph, { name: 'check' }), t('authorize')),
        h(
          'div',
          { className: 'jx-row jx-between' },
          h('span', { className: 'jx-muted' }, `已选 ${checked.size} 段`),
          h(
            'button',
            {
              className: 'jx-btn jx-btn-primary',
              disabled:
                busy ||
                dirty ||
                historical ||
                configChanged ||
                autoActive ||
                !connected ||
                checked.size === 0 ||
                !view.selectedProject ||
                !!quote,
              onClick: () => runAction(handleQuote()),
              type: 'button'
            },
            '上传所选并核算积分'
          )
        )
      ),
    // Quote confirmation
    quote
      ? h(
          'div',
          { className: 'jx-card jx-quote', ref: quoteRef },
          h('strong', null, `确认报价：${quote.project.name} #${quote.project.id}`),
          quote.items.map((item) =>
            h(
              'div',
              { key: item.shotId, className: 'jx-muted' },
              `${item.shotId} · ${item.modelName} · ${item.duration}s · ${item.costPoints} 积分`
            )
          ),
          h('div', null, `合计：${quote.totalPoints} 积分（跳过已有回执 ${quote.skippedCount} 段）`),
          h(
            'label',
            null,
            '本批积分上限 ',
            h('input', {
              ref: budgetEl,
              key: quote.token,
              className: 'jx-input',
              type: 'number',
              min: 0,
              defaultValue: quote.totalPoints,
              style: { width: 100 }
            })
          ),
          h(
            'div',
            { className: 'jx-row' },
            h(
              'button',
              {
                className: 'jx-btn jx-btn-primary',
                disabled: busy || dirty || configChanged,
                onClick: () => runAction(handleSubmit()),
                type: 'button'
              },
              `确认扣费并生成 ${quote.items.length} 段`
            ),
            h('button', { className: 'jx-btn', disabled: busy, onClick: () => setQuote(null), type: 'button' }, '取消')
          )
        )
      : null
  );
}
