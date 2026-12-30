/** @jsxRuntime classic */
import * as React from 'react';
import { AssetThumb } from './Thumbnails.tsx';
import type { CatalogAsset, ProjectPlan, ShotPlan } from '../shared/types.ts';
import { buildCatalog, catalogPage, extraAction, filterCatalog, type CatalogFilter } from '../core/catalog.ts';

export interface AssetManagerProps {
  plan: ProjectPlan;
  activeShot: ShotPlan | undefined;
  disabled: boolean;
  canJump?: boolean;
  lang: 'zh' | 'en';
  onJump: (index: number) => void;
  onPreview: (asset: CatalogAsset) => void;
  onExtra: (refKey: string, remove: boolean) => void;
}

const labels = {
  title: ['图片资产库', 'Image library'],
  browse: ['图库', 'Images'],
  missing: ['缺图', 'Missing'],
  conflicts: ['冲突', 'Conflicts'],
  query: ['搜索名称、造型、路径或镜头号', 'Search names, looks, paths or shots'],
  clear: ['清除筛选', 'Reset filters'],
  kind: ['图片类型', 'Image type'],
  all: ['全部', 'All'],
  character: ['人物', 'Cast'],
  scene: ['场景', 'Scenes'],
  item: ['物品', 'Props'],
  reference: ['参考图', 'Refs'],
  source: ['图片来源', 'Source'],
  cloud: ['云端', 'Cloud'],
  local: ['本地', 'Local'],
  usage: ['全部使用状态', 'All usage'],
  used: ['已使用', 'Used'],
  unused: ['未使用', 'Unused'],
  current: ['当前镜头', 'Current shot'],
  state: ['造型 / 时段', 'Look / time'],
  hint: [
    '补充图不替换原槽位。增删后会重新编排，请复核图序和正文。',
    'Extras do not replace a slot. Changes rebuild the plan. Review image order and edits.'
  ],
  noShot: ['先选择镜头，再增删补充图。', 'Select a shot to change extras.'],
  preview: ['点击图片查看原图', 'Click an image to view full size'],
  add: ['添加补充图', 'Add extra'],
  remove: ['移除补充图', 'Remove extra'],
  inUse: ['本镜已引用', 'In this shot'],
  jump: ['定位', 'Go to'],
  nextUse: ['下一处', 'Next use'],
  empty: [
    '暂无图片。将图片放入「资产」或分类图文件夹后重新编排。',
    'No images. Put images in 资产 or a category folder and rebuild.'
  ],
  noMatch: ['没有符合筛选条件的图片。', 'No matching images.'],
  noIssues: ['暂无此类问题。', 'No issues in this view.'],
  MISSING_ASSET: ['缺图或时段不符', 'Missing or wrong time of day'],
  AMBIGUOUS_ASSET: ['多张候选图', 'Ambiguous match'],
  DUPLICATE_ASSET: ['同图重复引用', 'Duplicate image'],
  EXTRA_ASSET_INVALID: ['补充图已失效', 'Invalid extra'],
  warning: ['已跳过', 'Skipped'],
  resolve: [
    '定位到镜头后，在镜头资产中选图或移除重复的补充图。',
    'Go to the shot to choose a reference or remove a duplicate extra.'
  ],
  omitted: [
    '已跳过的槽位需要先在「工程与编排」关闭跳过缺图，再重新编排。',
    'To bind skipped slots, turn off skipping missing images in Setup and rebuild.'
  ],
  prev: ['上一页', 'Previous'],
  next: ['下一页', 'Next'],
  results: ['结果', 'Results']
} as const;

const paths = {
  browse: 'M3 7h15v14H3zM7 3h14v14M3 17l5-5 4 4 2-2 4 4M14 10h.1',
  all: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  character: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM5 21v-1a7 5 0 0 1 14 0v1',
  scene: 'M3 4h18v16H3zM3 17l6-7 5 6 3-3 4 5M17 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  item: 'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  reference: 'M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  local: 'M3 5h7l2 2h9v13H3zM3 10h18',
  cloud: 'M7 19a5 5 0 0 1-1-9.9A6.5 6.5 0 0 1 18.5 10a4.5 4.5 0 0 1-1 9Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  zoom: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  jump: 'M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM12 2v5m0 10v5M2 12h5m10 0h5M12 12h.1',
  missing: 'M3 4h18v16H3zM3 16l5-5 4 4m5-7v4m0 3v.1',
  conflicts: 'M12 3l10 18H2zM12 9v5m0 3v.1',
  add: 'M5 12h14M12 5v14',
  remove: 'M5 12h14',
  check: 'M4 12l5 5L20 6',
  down: 'M5 9l7 7 7-7',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7'
};
function icon(name: keyof typeof paths, size = 16) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

const tabs = ['browse', 'missing', 'conflicts'] as const;
const kinds = ['all', 'character', 'scene', 'item', 'reference'] as const;
const sources = ['cloud', 'local'] as const;
const DEFAULT_SOURCE: (typeof sources)[number] = 'cloud';
type Filter = CatalogFilter & { state?: string };

export function AssetManager(props: AssetManagerProps) {
  const { workspaceRoot, planKey, ownerScope } = props.plan;
  return <CatalogPanel key={JSON.stringify([workspaceRoot, planKey, ownerScope])} {...props} />;
}

function CatalogPanel({
  plan,
  activeShot,
  disabled,
  canJump = !disabled,
  lang,
  onJump,
  onPreview,
  onExtra
}: AssetManagerProps) {
  const t = (key: keyof typeof labels) => labels[key][lang === 'zh' ? 0 : 1];
  const [expanded, setExpanded] = React.useState(true);
  const [tab, setTab] = React.useState<(typeof tabs)[number]>('browse');
  const [filter, setFilter] = React.useState<Filter>({ source: DEFAULT_SOURCE });
  const [page, setPage] = React.useState(0);
  const results = React.useRef<HTMLDivElement>(null);
  const index = React.useMemo(() => {
    const catalog = buildCatalog(plan);
    const counts = { all: catalog.entries.length, character: 0, scene: 0, item: 0, reference: 0, local: 0, cloud: 0 };
    const states = new Set<string>();
    for (const entry of catalog.entries) {
      counts[entry.asset.kind]++;
      counts[entry.asset.source]++;
      if (entry.asset.state) states.add(entry.asset.state);
      // Scene tags describe candidates; only actual bindings add searchable shot IDs.
      if (entry.shotIndices.length)
        entry.searchText +=
          ' ' +
          entry.shotIndices
            .map((i) => plan.shots[i]?.id)
            .join(' ')
            .normalize('NFKC')
            .toLowerCase();
    }
    return { ...catalog, counts, states: [...states].sort((a, b) => a.localeCompare(b, lang)) };
  }, [plan.assetsCatalog, plan.shots, lang]);
  const current = activeShot ? plan.shots.findIndex((s) => s.id === activeShot.id) : -1;
  const count = { browse: index.entries.length, missing: index.missing.length, conflicts: index.conflicts.length };
  const state = filter.state && index.states.includes(filter.state) ? filter.state : '';
  const matches = React.useMemo(() => {
    if (!expanded || tab !== 'browse') return [];
    const found = filterCatalog(index.entries, filter, current);
    return state ? found.filter(({ asset }) => asset.state === state) : found;
  }, [expanded, tab, index, filter, current, state]);
  const problems = tab === 'browse' ? [] : index[tab];
  const assetsPage = catalogPage(matches, page, 12);
  const issuesPage = catalogPage(problems, page);
  const pager = tab === 'browse' ? assetsPage : issuesPage;
  const update = (next: Filter) => {
    setFilter(next);
    setPage(0);
  };
  const jump = (i: number, cycle = false) => (
    <button
      type="button"
      className="jx-lib-jump"
      data-current={i === current}
      disabled={!canJump}
      onClick={() => onJump(i)}
    >
      {icon('jump', 14)}
      <span>
        {cycle ? t('nextUse') : t('jump')} {plan.shots[i]?.id}
      </span>
    </button>
  );
  function pagination(bottom = false) {
    const show = (n: number) => {
      setPage(n);
      if (bottom) results.current?.scrollIntoView({ block: 'start' });
    };
    return (
      pager.pages > 1 && (
        <div className="jx-lib-pager">
          <button
            type="button"
            className="jx-btn"
            disabled={!pager.page}
            title={t('prev')}
            aria-label={t('prev')}
            onClick={() => show(pager.page - 1)}
          >
            {icon('prev')}
          </button>
          <span>
            {pager.page + 1} / {pager.pages}
          </span>
          <button
            type="button"
            className="jx-btn"
            disabled={pager.page + 1 >= pager.pages}
            title={t('next')}
            aria-label={t('next')}
            onClick={() => show(pager.page + 1)}
          >
            {icon('next')}
          </button>
        </div>
      )
    );
  }

  return (
    <details open={expanded} className="jx-card jx-lib-shell" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary className="jx-lib-heading">
        <span className="jx-lib-mark">{icon('browse', 20)}</span>
        <strong>{t('title')}</strong>
        <b>{count.browse}</b>
        <span>
          {t('used')} {index.used}
        </span>
        {!expanded && (
          <span className="jx-lib-overview">
            {t('missing')} {count.missing} · {t('conflicts')} {count.conflicts}
          </span>
        )}
        {icon('down')}
      </summary>
      {expanded && (
        <div className="jx-lib-layout" data-browse={tab === 'browse'}>
          <div className="jx-lib-side">
            <div className="jx-lib-tabs" role="group" aria-label={t('title')}>
              {tabs.map((key) => (
                <button
                  key={key}
                  type="button"
                  data-tab={key}
                  data-issues={count[key] > 0}
                  aria-pressed={tab === key}
                  onClick={() => {
                    setTab(key);
                    setPage(0);
                  }}
                >
                  {icon(key)}
                  <span>{t(key)}</span>
                  <b>{count[key]}</b>
                </button>
              ))}
            </div>
            {tab === 'browse' && (
              <div className="jx-lib-kinds" role="group" aria-label={t('kind')}>
                {kinds.map((key) => (
                  <button
                    type="button"
                    key={key}
                    data-kind={key}
                    aria-pressed={(filter.kind ?? 'all') === key}
                    onClick={() => update({ ...filter, kind: key })}
                  >
                    <span>{icon(key, 19)}</span>
                    {t(key)}
                    <b>{index.counts[key]}</b>
                  </button>
                ))}
              </div>
            )}
          </div>
          {tab === 'browse' && (
            <>
              <div className="jx-lib-tools">
                <div className="jx-lib-sources" role="group" aria-label={t('source')}>
                  {sources.map((key) => (
                    <button
                      type="button"
                      key={key}
                      role="switch"
                      aria-checked={(filter.source ?? DEFAULT_SOURCE) === key}
                      onClick={() => update({ ...filter, source: key })}
                    >
                      {icon(key, 15)}
                      {t(key)}
                      <b>{index.counts[key]}</b>
                    </button>
                  ))}
                </div>
                <label className="jx-lib-search">
                  {icon('search', 17)}
                  <input
                    type="search"
                    className="jx-input"
                    placeholder={t('query')}
                    aria-label={t('query')}
                    value={filter.query ?? ''}
                    onChange={(e) => update({ ...filter, query: e.currentTarget.value })}
                  />
                </label>
                <div className="jx-lib-filters">
                  <select
                    className="jx-select"
                    aria-label={t('usage')}
                    value={filter.usage ?? 'all'}
                    onChange={(e) => update({ ...filter, usage: e.currentTarget.value as Filter['usage'] })}
                  >
                    <option value="all">{t('usage')}</option>
                    {(['used', 'unused', 'current'] as const).map((key) => (
                      <option key={key} value={key}>
                        {t(key)}
                      </option>
                    ))}
                  </select>
                  {index.states.length > 0 && (
                    <select
                      className="jx-select"
                      aria-label={t('state')}
                      value={state}
                      onChange={(e) => update({ ...filter, state: e.currentTarget.value })}
                    >
                      <option value="">{t('state')}</option>
                      {index.states.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              <div className="jx-lib-target">
                {activeShot && current >= 0 ? (
                  <>
                    <button
                      type="button"
                      disabled={!canJump}
                      onClick={() => onJump(current)}
                      title={`${t('jump')} ${activeShot.id}`}
                    >
                      {icon('jump')}
                      <span>
                        {t('current')} <strong>{activeShot.id}</strong>
                      </span>
                      {icon('next', 13)}
                    </button>
                    <span>{t('hint')}</span>
                  </>
                ) : (
                  <span>{t('noShot')}</span>
                )}
              </div>
            </>
          )}
          {tab !== 'browse' && (
            <div className="jx-lib-guidance">
              {t('resolve')} {problems.some((p) => p.warning) && t('omitted')}
            </div>
          )}
          <div className="jx-lib-results" ref={results}>
            <div className="jx-lib-resultbar">
              <span role="status">
                {t('results')} <b>{tab === 'browse' ? matches.length : problems.length}</b>
              </span>
              {tab === 'browse' && (
                <button
                  className="jx-lib-clear"
                  type="button"
                  onClick={() => update({ source: filter.source ?? DEFAULT_SOURCE })}
                >
                  {t('clear')}
                </button>
              )}
              {matches.length > 0 && (
                <span className="jx-lib-tip">
                  {icon('zoom', 13)}
                  {t('preview')}
                </span>
              )}
              {pagination()}
            </div>
            {!pager.rows.length && (
              <div className="jx-lib-blank">
                {icon(tab === 'browse' ? 'browse' : 'check', 32)}
                {t(tab !== 'browse' ? 'noIssues' : count.browse ? 'noMatch' : 'empty')}
              </div>
            )}
            {tab === 'browse' && (
              <div className="jx-lib-grid">
                {assetsPage.rows.map(({ asset, shotIndices }) => {
                  const action = extraAction(asset, activeShot);
                  const usedAt = shotIndices.indexOf(current);
                  const nextUse = shotIndices[usedAt + 1] ?? shotIndices[0];
                  const secondary = asset.localPath || `#${asset.id}`;
                  // A local file called “正面” may be nested under a particular character and look.
                  const name =
                    [asset.baseName, asset.state, asset.label]
                      .filter(Boolean)
                      .filter((part, i, parts) => !parts.slice(i + 1).some((s) => s.includes(part)))
                      .join(' · ') || secondary;
                  return (
                    <article
                      className="jx-lib-photo"
                      key={asset.refKey}
                      data-kind={asset.kind}
                      data-current={usedAt >= 0}
                    >
                      <div className="jx-lib-frame">
                        <AssetThumb asset={asset} alt={name} className="jx-lib-thumb" onOpen={() => onPreview(asset)} />
                        <span className="jx-lib-origin" data-source={asset.source}>
                          {icon(asset.source, 14)}
                          {t(asset.source)}
                        </span>
                        <span className="jx-lib-zoom">{icon('zoom', 15)}</span>
                      </div>
                      <div className="jx-lib-caption">
                        <div className="jx-lib-meta">
                          <span>
                            {icon(asset.kind, 14)}
                            {t(asset.kind)}
                          </span>
                          <span>{shotIndices.length ? `${t('used')} ${shotIndices.length}` : t('unused')}</span>
                        </div>
                        <strong title={name}>{name}</strong>
                        <span className="jx-lib-path" title={secondary}>
                          {secondary}
                        </span>
                      </div>
                      <div className="jx-lib-actions">
                        {nextUse !== undefined && jump(nextUse, usedAt >= 0 && shotIndices.length > 1)}
                        {action === 'in-use' ? (
                          <span className="jx-lib-in-use">
                            {icon('check', 15)}
                            {t('inUse')}
                          </span>
                        ) : (
                          action !== 'no-shot' && (
                            <button
                              type="button"
                              className="jx-btn jx-lib-extra"
                              data-action={action}
                              disabled={disabled}
                              title={`${t(action)} · ${activeShot?.id}`}
                              aria-label={`${t(action)} ${name} · ${activeShot?.id}`}
                              onClick={() => onExtra(asset.refKey, action === 'remove')}
                            >
                              {icon(action, 14)}
                              {t(action)}
                            </button>
                          )
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {issuesPage.rows.map(({ code, shotIndex, warning, slotKey, extraKey }, i) => (
              <div className="jx-lib-issue" data-skipped={warning} key={`${shotIndex}:${code}:${i}`}>
                {icon(tab)}
                <div>
                  <strong>
                    {t(code)}
                    {warning && ` · ${t('warning')}`}
                  </strong>
                  {slotKey && <div>{slotKey}</div>}
                </div>
                {jump(shotIndex)}
                {extraKey && shotIndex === current && (
                  <button
                    type="button"
                    className="jx-btn jx-lib-extra"
                    data-action="remove"
                    disabled={disabled}
                    onClick={() => onExtra(extraKey, true)}
                  >
                    {t('remove')}
                  </button>
                )}
              </div>
            ))}
            {pagination(true)}
          </div>
        </div>
      )}
    </details>
  );
}
