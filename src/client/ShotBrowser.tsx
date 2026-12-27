/* @jsxRuntime classic */
import * as React from 'react';
import { clock, isBound, suggestions } from './director-model.ts';
import type { CatalogAsset, ResolvedReference, ShotPlan, VideoJobRecord } from '../shared/types.ts';
import { productionState } from './production.ts';
import { AssetThumb } from './Thumbnails.tsx';
import { STAGE_CSS } from './StageCanvas.tsx';

export interface ShotBrowserProps {
  rows: ShotPlan[];
  catalog: CatalogAsset[];
  activeIdx: number;
  checked: Set<string>;
  jobs: VideoJobRecord[];
  onPick: (index: number) => boolean;
  onOpen: (asset: ResolvedReference | CatalogAsset) => void;
  disabled: boolean;
  lang: 'zh' | 'en';
}

const PAGE_SIZE = 24;
const statuses = {
  ready: ['可选', 'Ready'],
  done: ['已完成', 'Done'],
  running: ['处理中', 'In progress'],
  tail: ['待尾帧', 'Awaiting frame'],
  blocked: ['有阻塞', 'Blocked'],
  model: ['待选模型', 'No model'],
  failed: ['失败', 'Failed'],
  unknown: ['待核对', 'Unconfirmed'],
  warning: ['有提示', 'Warning']
} as const;
type Status = keyof typeof statuses;

const paths = {
  strip: 'M3 4h18v16H3zM8 4v16M3 9h5m-5 6h5m4-6h5m-5 6h5',
  locate: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM11 12h2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6',
  clear: 'M6 6l12 12M18 6 6 18',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  scene: 'M3 10V4h18v16H3v-5l5-5 6 6 3-3 4 4M16 8h1',
  cast: 'M4 21a8 8 0 0 1 16 0M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  enlarge: 'M3 10V3h7m4 0h7v7m0 4v7h-7m-4 0H3v-7',
  warning: 'M12 3 2 21h20ZM12 9v5m0 3v.1',
  check: 'M4 12l5 5L20 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2'
};
function Icon({ name, size = 15 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function indexShots(rows: ShotPlan[], jobs: VideoJobRecord[]) {
  const state = productionState(rows, jobs);
  return rows.map((shot, index) => {
    const status: Status = state.statusOf(shot);
    return { shot, index, status, eligible: state.eligible.has(shot.id) };
  });
}

function ShotImages({
  shot,
  catalog,
  onOpen,
  disabled,
  lang
}: Pick<ShotBrowserProps, 'catalog' | 'onOpen' | 'disabled' | 'lang'> & { shot: ShotPlan }) {
  const zh = lang === 'zh';
  // Only explicitly resolved non-extra slots represent the scene and cast. A suggestion is preview-only.
  const slot = shot.references.find((ref) => ref.kind === 'scene' && !ref.extra);
  const scene = slot && isBound(slot) ? slot : undefined;
  const candidate = React.useMemo(
    () => (slot && !scene ? suggestions(shot, slot, catalog)[0] : undefined),
    [slot, scene, shot, catalog]
  );
  const pending =
    slot?.confidence === 'ambiguous' ||
    shot.issues.some((i) => i.code === 'AMBIGUOUS_ASSET' && i.slotKey?.startsWith('场景·'));
  const missing = pending ? (zh ? '待选场景' : 'Pick scene') : zh ? '缺场景图' : 'No scene';
  const cast = new Map<string, ResolvedReference | undefined>();
  for (const ref of shot.references)
    if (ref.kind === 'character' && !ref.extra)
      cast.set(ref.slotKey.startsWith('人物·') ? ref.slotKey.slice(3) : ref.name, ref);
  // With “allow missing” enabled the planner omits unresolved slots from references.
  for (const name of Object.keys(shot.positions)) if (!cast.has(name)) cast.set(name, undefined);
  for (const issue of shot.issues)
    if (issue.slotKey?.startsWith('人物·')) {
      const name = issue.slotKey.slice(3);
      if (!cast.has(name)) cast.set(name, undefined);
    }
  const actors = [...cast];
  function thumbnail(asset: ResolvedReference | CatalogAsset, kind: string, className: string) {
    const label = `${shot.id} · ${kind} / ${asset.label || kind}`;
    return (
      <AssetThumb
        asset={asset}
        className={className}
        alt={label}
        onOpen={() => {
          if (!disabled) onOpen({ ...asset, label });
        }}
      />
    );
  }
  return (
    <fieldset
      className="jx-shot-media"
      disabled={disabled}
      aria-label={zh ? '场景与人物参考图' : 'Scene and cast references'}
    >
      <div className="jx-shot-frame" data-candidate={!!candidate}>
        {scene ? (
          thumbnail(scene, zh ? scene.slotKey : 'Scene', 'jx-shot-cover')
        ) : candidate ? (
          thumbnail(candidate, zh ? '候选 · 未绑定' : 'Candidate · not bound', 'jx-shot-cover')
        ) : (
          <span className="jx-shot-blank jx-shot-cover" role="img" aria-label={missing} data-pending={pending}>
            <Icon name="scene" size={18} />
            {missing}
          </span>
        )}
        {candidate ? (
          <span className="jx-shot-caption" aria-hidden="true">
            <Icon name="warning" size={12} />
            {zh ? '候选未绑定' : 'Candidate'}
          </span>
        ) : (
          scene && (
            <span className="jx-shot-caption" aria-hidden="true">
              <Icon name="enlarge" size={11} />
              {zh ? '放大' : 'View'}
            </span>
          )
        )}
      </div>
      {!!actors.length && (
        <div className="jx-shot-cast">
          {actors.slice(0, actors.length > 3 ? 2 : 3).map(([name, asset]) => {
            const empty = `${name} · ${zh ? '未绑定' : 'Unassigned'}`;
            return (
              <React.Fragment key={name}>
                {asset && isBound(asset) ? (
                  thumbnail(asset, zh ? asset.slotKey : name, 'jx-shot-portrait')
                ) : (
                  <span className="jx-shot-blank jx-shot-portrait" role="img" aria-label={empty} title={empty}>
                    <Icon name="cast" size={14} />
                  </span>
                )}
              </React.Fragment>
            );
          })}
          {actors.length > 3 && (
            <span
              className="jx-shot-more"
              title={actors
                .slice(2)
                .map(([name]) => name)
                .join(zh ? '、' : ', ')}
            >
              +{actors.length - 2}
            </span>
          )}
        </div>
      )}
    </fieldset>
  );
}

/** Scroll only the filmstrip. Opening a project must not scroll the host or the editor. */
function reveal(track: HTMLOListElement, item: HTMLLIElement | null) {
  if (!item) {
    track.scrollTop = 0;
    track.scrollLeft = 0;
    return;
  }
  const top = item.offsetTop - track.scrollTop;
  const left = item.offsetLeft - track.scrollLeft;
  if (top < 0 || top + item.offsetHeight > track.clientHeight)
    track.scrollTop += top + (item.offsetHeight - track.clientHeight) / 2;
  if (left < 0 || left + item.offsetWidth > track.clientWidth)
    track.scrollLeft += left + (item.offsetWidth - track.clientWidth) / 2;
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const pageOf = (position: number) => Math.floor(Math.max(0, position) / PAGE_SIZE);

function excerpt(plot: string, query: string) {
  const start = query ? normalize(plot).indexOf(query) : -1;
  const end = start + query.length;
  if (start < 0 || normalize(plot.slice(start, end)) !== query) return plot;
  return (
    <>
      {start > 3 && '…'}
      {plot.slice(Math.max(0, start - 3), start)}
      <mark>{plot.slice(start, end)}</mark>
      {plot.slice(end)}
    </>
  );
}

export function ShotBrowser({
  rows,
  catalog,
  activeIdx,
  checked,
  jobs,
  onPick,
  onOpen,
  disabled,
  lang
}: ShotBrowserProps) {
  const zh = lang === 'zh';
  const [expanded, setExpanded] = React.useState(false);
  const toggle = React.useRef<HTMLButtonElement>(null);
  const indexId = React.useId();
  const pick = (index: number) => {
    if (disabled) return;
    const accepted = onPick(index);
    if (accepted === false) return;
    if (toggle.current?.getClientRects().length) {
      toggle.current.focus({ preventScroll: true });
      setExpanded(false);
    }
  };
  const [episode, setEpisode] = React.useState('');
  const [filter, setFilter] = React.useState('');
  const [query, setQuery] = React.useState('');
  const [page, setPage] = React.useState(() => pageOf(activeIdx));
  const search = React.useRef<HTMLInputElement>(null);
  const track = React.useRef<HTMLOListElement>(null);
  const current = React.useRef<HTMLLIElement>(null);
  const shots = React.useMemo(() => indexShots(rows, jobs), [rows, jobs]);
  const documents = React.useMemo(
    () => rows.map((s) => normalize([s.id, s.heading, s.place, s.timeOfDay, s.source].join(' '))),
    [rows]
  );
  const statusCounts = React.useMemo(() => {
    const counts = new Map<Status, number>();
    for (const { status } of shots) counts.set(status, (counts.get(status) ?? 0) + 1);
    return (['tail', 'blocked', 'failed', 'unknown', 'model', 'running', 'ready', 'done', 'warning'] as const)
      .map((key) => [key, counts.get(key) ?? 0] as const)
      .filter(([, count]) => count > 0);
  }, [shots]);
  const hasContinuations = React.useMemo(() => rows.some((shot) => Boolean(shot.previousShotId)), [rows]);
  const episodes = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(String(row.episode), (counts.get(String(row.episode)) ?? 0) + 1);
    return counts;
  }, [rows]);
  const selectedEpisode = episodes.has(episode) ? episode : '';
  const active = rows[activeIdx];
  const previousId = React.useRef(active?.id);
  const term = normalize(query);
  const segment = /^(?:#|第)\s*(\d+)\s*段?$/.exec(term);
  const shotNumber = /^\d+-\d+(?:\.\d+)?$/.test(term);
  const visible = shots.filter(({ shot, index, status, eligible }) => {
    if (selectedEpisode && String(shot.episode) !== selectedEpisode) return false;
    if (
      filter &&
      !(filter === 'selected'
        ? checked.has(shot.id)
        : filter === 'eligible'
          ? eligible
          : filter === 'issues'
            ? shot.issues.length > 0
            : status === filter)
    )
      return false;
    if (segment) return shot.segmentNo === Number(segment[1]);
    if (shotNumber) return shot.id === term || shot.scene === term;
    return !term || documents[index]!.includes(term);
  });
  const groups = new Map<number, { count: number; seconds: number }>();
  for (const { shot } of visible) {
    const group = groups.get(shot.episode) ?? { count: 0, seconds: 0 };
    group.count++;
    group.seconds += shot.duration;
    groups.set(shot.episode, group);
  }
  const pages = Math.ceil(visible.length / PAGE_SIZE);
  const at = Math.min(page, Math.max(0, pages - 1));
  const subset = visible.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  const pos = visible.findIndex(({ index }) => index === activeIdx);
  const reset = () => {
    setEpisode('');
    setFilter('');
    setQuery('');
    setPage(pageOf(activeIdx));
  };
  const locateCurrent = () => {
    if (pos < 0) reset();
    else setPage(pageOf(pos));
    if (track.current && current.current) reveal(track.current, current.current);
  };
  React.useLayoutEffect(() => {
    // An external jump (for example from the issue report) takes precedence over old filters.
    const jumped = previousId.current !== active?.id;
    previousId.current = active?.id;
    if (jumped && active) locateCurrent();
    else if (track.current) reveal(track.current, current.current);
  }, [activeIdx, active?.id, pos, selectedEpisode, filter, at, term]);
  React.useLayoutEffect(() => {
    const list = track.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (list.clientWidth && current.current) reveal(list, current.current);
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const title = zh ? '镜头索引' : 'Shot index';
  const locate =
    pos >= 0
      ? zh
        ? '定位当前段'
        : 'Locate current shot'
      : zh
        ? '清除筛选并定位当前段'
        : 'Clear filters and locate current shot';
  const searchLabel = zh ? '搜剧本、地点、镜号或 #段号' : 'Script, place, shot ID or #segment';
  const filters = [
    ['', zh ? '全部状态' : 'All statuses'],
    ['selected', zh ? '已选' : 'Selected'],
    ['eligible', zh ? '可勾选' : 'Eligible'],
    ['issues', zh ? '有问题' : 'With issues'],
    ...(['tail', 'blocked', 'model', 'running', 'done', 'failed', 'unknown', 'warning', 'ready'] as const).map(
      (key) => [key, statuses[key][zh ? 0 : 1]]
    )
  ];
  return (
    <section className="jx-browser" aria-label={title} data-expanded={expanded}>
      <div className="jx-shot-tools">
        <div className="jx-shot-bar">
          <strong>
            <Icon name="strip" size={17} />
            {title}
          </strong>
          <span className="jx-shot-count" role="status">
            {visible.length} / {rows.length}
          </span>
          {active && (
            <button
              type="button"
              className="jx-shot-locate"
              title={`${locate} ${active.id}`}
              aria-label={`${locate} ${active.id}`}
              onClick={() => {
                setExpanded(true);
                locateCurrent();
              }}
            >
              <Icon name="locate" />
              <span>
                <span className="jx-current-word">{zh ? '当前' : 'Current'} </span>
                {active.id}
              </span>
            </button>
          )}
          <button
            type="button"
            ref={toggle}
            className="jx-index-toggle"
            aria-expanded={expanded}
            aria-controls={indexId}
            onClick={() => setExpanded((on) => !on)}
          >
            {expanded
              ? zh
                ? '收起'
                : 'Less'
              : term || filter || selectedEpisode
                ? zh
                  ? '已筛选'
                  : 'Filtered'
                : zh
                  ? '展开筛选'
                  : 'Browse'}
            <Icon name="next" size={13} />
          </button>
        </div>
        {statusCounts.length > 0 && (
          <div className="jx-shot-summary" role="group" aria-label={zh ? '镜头状态概览' : 'Shot status overview'}>
            {statusCounts.map(([key, count]) => (
              <button
                type="button"
                key={key}
                className="jx-shot-summary-item"
                data-status={key}
                aria-pressed={filter === key}
                title={zh ? `筛选：${statuses[key][0]}（${count} 段）` : `Filter: ${statuses[key][1]} (${count})`}
                onClick={() => {
                  setFilter(filter === key ? '' : key);
                  setPage(0);
                }}
              >
                {statuses[key][zh ? 0 : 1]}
                <b>{count}</b>
              </button>
            ))}
          </div>
        )}
        {hasContinuations && (
          <div className="jx-shot-help">
            {zh
              ? '同场多段按顺序生成：先做每场第一镜，生成成功后到「成片与回执」提取续接尾帧并上传，下一镜才解锁；标记“待尾帧”的镜头就是还在等前段尾帧的镜头。'
              : 'Shots in one scene unlock in order: generate the first shot, extract and upload its tail frame on the Delivery page, then the next shot unlocks. Shots marked “Awaiting frame” are waiting for that tail frame.'}
          </div>
        )}
        <div className="jx-shot-search">
          <Icon name="search" />
          <input
            type="search"
            ref={search}
            value={query}
            aria-label={searchLabel}
            placeholder={searchLabel}
            autoComplete="off"
            onChange={(e) => {
              setPage(0);
              setQuery(e.currentTarget.value);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Escape' && query) {
                e.preventDefault();
                e.stopPropagation();
                setQuery('');
                setPage(0);
              }
              if (e.key === 'Enter' && term && subset[0] && !disabled) {
                e.preventDefault();
                pick(subset[0].index);
              }
            }}
          />
          {query && (
            <button
              type="button"
              aria-label={zh ? '清除搜索' : 'Clear search'}
              onClick={() => {
                setPage(0);
                setQuery('');
                search.current?.focus({ preventScroll: true });
              }}
            >
              <Icon name="clear" />
            </button>
          )}
        </div>
        <div className="jx-shot-filters">
          <select
            className="jx-select"
            aria-label={zh ? '筛选集数' : 'Filter by episode'}
            value={selectedEpisode}
            onChange={(e) => {
              setPage(0);
              setEpisode(e.currentTarget.value);
            }}
          >
            <option value="">{zh ? '全部集数' : 'All episodes'}</option>
            {[...episodes].map(([ep, n]) => (
              <option key={ep} value={ep}>
                {zh ? `第 ${ep} 集 · ${n} 段` : `Ep. ${ep} · ${n}`}
              </option>
            ))}
          </select>
          <select
            className="jx-select"
            aria-label={zh ? '筛选状态' : 'Filter by status'}
            value={filter}
            onChange={(e) => {
              setPage(0);
              setFilter(e.currentTarget.value);
            }}
          >
            {filters.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {pages > 1 && (
          <nav className="jx-shot-pages" aria-label={zh ? '镜头分页' : 'Shot pages'}>
            <button type="button" disabled={!at} onClick={() => setPage(at - 1)}>
              <Icon name="prev" size={13} />
              {zh ? '上页' : 'Prev'}
            </button>
            <select
              className="jx-select"
              aria-label={zh ? '跳转页码' : 'Go to page'}
              value={at}
              onChange={(e) => setPage(Number(e.currentTarget.value))}
            >
              {Array.from({ length: pages }, (_, i) => (
                <option key={i} value={i}>
                  {i + 1}/{pages} · {i * PAGE_SIZE + 1}–{Math.min(visible.length, (i + 1) * PAGE_SIZE)}
                </option>
              ))}
            </select>
            <button type="button" disabled={at + 1 === pages} onClick={() => setPage(at + 1)}>
              {zh ? '下页' : 'Next'}
              <Icon name="next" size={13} />
            </button>
          </nav>
        )}
      </div>
      {!visible.length && (
        <div className="jx-shot-empty">
          {rows.length ? (zh ? '没有符合筛选条件的镜头' : 'No matching shots') : zh ? '尚无镜头' : 'No shots yet'}
          {!!rows.length && (
            <button type="button" className="jx-btn" onClick={reset}>
              {zh ? '清除筛选' : 'Clear filters'}
            </button>
          )}
        </div>
      )}
      <ol className="jx-shot-track" id={indexId} ref={track} aria-label={title} start={at * PAGE_SIZE + 1}>
        {subset.map(({ shot, index, status }, i) => {
          const isCurrent = index === activeIdx;
          const plot =
            shot.source
              .replace(/^[\s△▲]+/gm, '')
              .replace(/\s+/g, ' ')
              .trim() ||
            shot.beats[0]?.text ||
            shot.heading;
          const place = [shot.place, shot.timeOfDay].filter(Boolean).join(' · ') || shot.heading;
          const segmentLabel = zh ? `第${shot.segmentNo}段` : `Segment ${shot.segmentNo}`;
          const group = groups.get(shot.episode)!;
          return (
            <li key={shot.id} ref={isCurrent ? current : undefined}>
              {groups.size > 1 && shot.episode !== subset[i - 1]?.shot.episode && (
                <div className="jx-shot-group">
                  <strong>{zh ? `第 ${shot.episode} 集` : `Episode ${shot.episode}`}</strong>
                  <span>
                    {group.count} {zh ? '段' : 'shots'} · {clock(group.seconds)}
                  </span>
                </div>
              )}
              <div className="jx-shot-row" data-current={isCurrent}>
                <ShotImages shot={shot} catalog={catalog} onOpen={onOpen} lang={lang} disabled={disabled} />
                <button
                  type="button"
                  className="jx-shot-pick"
                  disabled={disabled}
                  aria-current={isCurrent || undefined}
                  onClick={() => pick(index)}
                  title={`${shot.id} · ${segmentLabel} · ${shot.heading}\n${plot}`}
                >
                  <span className="jx-shot-meta">
                    <strong>{shot.id}</strong>
                    <span aria-label={segmentLabel}>#{String(shot.segmentNo).padStart(2, '0')}</span>
                    <b>
                      <Icon name="clock" size={12} />
                      {shot.duration}s
                    </b>
                  </span>
                  <span className="jx-shot-place">{place}</span>
                  <span className="jx-shot-plot">{excerpt(plot, term)}</span>
                  <span className="jx-shot-flags">
                    {shot.previousShotId && (
                      <span
                        className="jx-shot-cont"
                        title={
                          zh
                            ? `续接前段 ${shot.previousShotId}：生成前段并提取尾帧后解锁`
                            : `Continues ${shot.previousShotId}: unlocks after its tail frame is extracted`
                        }
                      >
                        <Icon name="prev" size={11} />
                        {zh ? '续前段' : 'Continues'}
                      </span>
                    )}
                    <span
                      data-status={status}
                      title={
                        shot.issues.length
                          ? shot.issues.map((i) => i.message).join('\n')
                          : zh
                            ? statuses[status][0]
                            : statuses[status][1]
                      }
                    >
                      {status === 'done' && <Icon name="check" size={13} />}
                      {statuses[status][zh ? 0 : 1]}
                    </span>
                    {checked.has(shot.id) && (
                      <span className="jx-shot-checked">
                        <Icon name="check" size={13} />
                        {zh ? '已选' : 'Selected'}
                      </span>
                    )}
                  </span>
                </button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export const BOARD_CSS =
  STAGE_CSS +
  `
.jx-root .jx-browser { display:flex; flex-direction:column; align-self:stretch; width:100%; min-width:0; min-height:0; padding:0; overflow:clip; border:1px solid var(--jx-rule); border-radius:var(--jx-corner); background:var(--jx-surface); color:var(--jx-ink); font-variant-numeric:tabular-nums; }
.jx-browser svg { flex:none; }
.jx-shot-tools { flex:none; display:grid; grid-template-columns:minmax(0,1fr); gap:8px; padding:0 12px 8px; border-bottom:1px solid var(--jx-rule); }
.jx-shot-tools .jx-shot-bar {min-height:calc(var(--jx-heading) - 1px);border-bottom:1px solid var(--jx-rule);margin:0 -12px;padding:0 12px;}
.jx-shot-tools .jx-shot-bar strong {font-size:14px;}
.jx-index-toggle {display:none;align-items:center;gap:4px;border:0;border-radius:6px;background:var(--jx-panel);font:inherit;font-size:12px;padding:5px 7px;color:var(--jx-accent);}
.jx-index-toggle svg {transform:rotate(90deg);}
.jx-index-toggle[aria-expanded=true] svg {transform:rotate(-90deg);}
.jx-shot-bar,.jx-shot-bar strong,.jx-shot-locate,.jx-shot-search,.jx-shot-pages,.jx-shot-pages button,.jx-shot-meta,.jx-shot-meta b,.jx-shot-flags,.jx-shot-checked,.jx-shot-cast,.jx-shot-caption { display:flex; align-items:center; gap:4px; min-width:0; }
.jx-shot-bar { gap:6px; flex-wrap:wrap; }
.jx-shot-bar strong { font-size:13px; font-weight:650; }
.jx-shot-bar strong svg,.jx-shot-checked { color:var(--jx-accent); }
.jx-shot-count,.jx-shot-group { font-size:11px; color:var(--jx-low); white-space:nowrap; }
.jx-shot-locate,.jx-shot-search button,.jx-shot-pages button,.jx-shot-pick { appearance:none; border:0; background:transparent; text-align:start; color:inherit; cursor:pointer; padding:0; font:inherit; min-width:0; }
.jx-shot-locate,.jx-shot-pages button,.jx-shot-search button { justify-content:center; color:var(--jx-accent); font-size:11.5px; font-weight:600; border-radius:5px; min-height:25px; padding:0 4px; }
.jx-shot-locate { margin-inline-start:auto; max-width:100%; background:var(--jx-soft); }
.jx-shot-locate:hover,.jx-shot-pages button:not(:disabled):hover,.jx-shot-search button:hover { background:color-mix(in srgb,var(--jx-accent) 14%,var(--jx-surface)); }
.jx-shot-search { border:1px solid var(--jx-rule); padding:0 3px 0 8px; min-height:30px; border-radius:6px; color:var(--jx-low); background:var(--jx-panel); }
.jx-shot-search input { appearance:none; flex:1; min-width:0; width:100%; font:inherit; font-size:12px; border:0; outline:none; padding:3px; background:transparent; color:var(--jx-ink); }
.jx-root .jx-shot-search input:focus-visible { outline:none; }
.jx-shot-search input::placeholder { color:var(--jx-low); opacity:1; }
.jx-shot-search input::-webkit-search-cancel-button { display:none; }
.jx-shot-search button { display:grid; place-items:center; color:var(--jx-low); }
.jx-shot-filters { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.jx-root .jx-browser .jx-select { width:100%; min-width:0; min-height:30px; padding:3px 5px; font-size:12px; color:var(--jx-ink); background:var(--jx-surface); border:1px solid var(--jx-rule); border-radius:6px; cursor:pointer; }
.jx-shot-pages { display:grid;grid-template-columns:auto minmax(0,1fr) auto; gap:4px; }
.jx-shot-pages button { flex:none; gap:2px; }
.jx-shot-pages button:disabled { opacity:.48; cursor:default; color:var(--jx-low); }
.jx-root .jx-shot-pages .jx-select { text-align:center; font-size:11px; min-height:25px; padding:2px; border-color:transparent; background:var(--jx-panel); }
.jx-shot-track { position:relative; display:flex; gap:6px; padding:6px; margin:0; min-height:0; list-style:none; overflow-x:auto; overflow-y:hidden; overscroll-behavior-x:contain; scroll-snap-type:x proximity; scrollbar-width:thin; scrollbar-color:var(--jx-rule) transparent; }
.jx-shot-track:empty,.jx-shot-group { display:none; }
.jx-shot-track>li { min-width:0; flex:0 0 clamp(220px,94%,248px); scroll-snap-align:start; }
.jx-shot-row { position:relative; isolation:isolate; display:grid; grid-template-columns:80px minmax(0,1fr); gap:8px; padding:6px 8px; align-items:center; border:1px solid var(--jx-rule); border-radius:7px; }
.jx-shot-row:hover { background:var(--jx-panel); }
.jx-shot-row[data-current=true] { background:var(--jx-soft); box-shadow:inset 3px 0 var(--jx-accent); border-color:var(--jx-accent); }
.jx-shot-row[data-current=true] .jx-shot-meta strong { color:var(--jx-accent); }
.jx-shot-media { display:flex; flex-direction:column; gap:4px; width:80px; min-inline-size:0; margin:0; padding:0; border:0; }
.jx-shot-frame { position:relative; width:100%; height:46px; }
.jx-shot-frame:only-child { height:74px; }
.jx-browser .jx-shot-media .jx-thumb { position:relative; z-index:1; min-height:0; min-width:0; margin:0; padding:0; color:var(--jx-low); background:var(--jx-panel); border-color:var(--jx-rule); }
.jx-browser .jx-shot-media .jx-thumb:hover { border-color:var(--jx-accent); }
.jx-browser .jx-shot-media .jx-shot-cover { width:100%; height:100%; border-radius:5px; }
.jx-browser .jx-shot-media .jx-thumb img { object-fit:contain; background:var(--jx-night); }
.jx-shot-caption { pointer-events:none; position:absolute; z-index:2; bottom:2px; right:2px; gap:3px; justify-content:center; white-space:nowrap; border-radius:3px; font-size:11px; font-weight:550; line-height:16px; padding:0 4px; color:var(--jx-white); background:color-mix(in srgb,var(--jx-night) 88%,transparent); }
.jx-shot-frame[data-candidate=false] .jx-thumb:not(:has(img))+.jx-shot-caption { display:none; }
.jx-shot-frame[data-candidate=true] .jx-shot-caption { left:2px; padding:0 1px; background:var(--jx-night); color:var(--jx-gold); }
.jx-browser .jx-shot-frame[data-candidate=true] .jx-thumb { border:1px dashed var(--jx-amber); }
.jx-browser .jx-shot-frame[data-candidate=true] .jx-thumb:not(:has(img)) { padding-bottom:16px; }
.jx-browser .jx-shot-media .jx-shot-portrait,.jx-shot-more { flex:none; width:24px; height:24px; border-radius:5px; }
.jx-shot-blank,.jx-shot-more { display:flex; flex-direction:column; gap:2px; align-items:center; justify-content:center; background:var(--jx-panel); color:var(--jx-low); font-size:11px; line-height:1.3; white-space:nowrap; }
.jx-shot-blank { border:1px dashed var(--jx-rule); }
.jx-shot-blank[data-pending=true] { color:var(--jx-amber); }
.jx-shot-more { position:relative; z-index:1; }
.jx-shot-pick { display:flex; flex-direction:column; align-self:stretch; align-items:stretch; justify-content:center; gap:2px; line-height:1.33; }
.jx-shot-pick::after { content:''; position:absolute; inset:0; border-radius:inherit; }
.jx-shot-pick:disabled,.jx-browser .jx-thumb:disabled { cursor:default; }
.jx-root .jx-browser .jx-shot-pick:focus-visible { outline:none; }
.jx-shot-pick:focus-visible::after,.jx-root .jx-browser :is(.jx-shot-locate,.jx-select,.jx-thumb,.jx-shot-pages button):focus-visible,.jx-shot-search:focus-within { outline:2px solid var(--jx-accent); outline-offset:-2px; }
.jx-shot-meta { gap:6px; white-space:nowrap; }
.jx-shot-meta strong { font-size:13px; font-weight:700; }
.jx-shot-meta>span,.jx-shot-meta b { font-size:11px; color:var(--jx-low); }
.jx-shot-meta b { margin-inline-start:auto; flex:none; gap:3px; font-weight:550; }
.jx-shot-meta strong,.jx-shot-locate span,.jx-shot-place,.jx-shot-plot { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.jx-shot-place { font-size:12px; font-weight:600; }
.jx-shot-plot { font-size:12px; color:var(--jx-low); }
.jx-shot-plot mark { color:var(--jx-night); background:var(--jx-gold); }
.jx-shot-flags { justify-content:space-between; flex-wrap:wrap; gap:2px; font-size:11px; font-weight:600; }
.jx-shot-flags [data-status] { display:inline-flex; align-items:center; gap:5px; padding:1px 5px; border-radius:4px; background:color-mix(in srgb,currentColor 9%,var(--jx-surface)); }
.jx-shot-flags [data-status]::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; }
.jx-shot-flags [data-status=ready] { color:var(--jx-accent); }
.jx-shot-flags [data-status=done] { color:var(--jx-accent); gap:2px; }
.jx-shot-flags [data-status=done]::before { display:none; }
.jx-shot-flags [data-status=running] { color:var(--jx-blue); }
.jx-shot-flags [data-status=tail] { color:var(--jx-purple); }
.jx-shot-flags :is([data-status=blocked],[data-status=failed]) { color:var(--jx-red); }
.jx-shot-flags :is([data-status=unknown],[data-status=warning],[data-status=model]) { color:var(--jx-amber); }
.jx-shot-checked { gap:2px; }
.jx-shot-empty { display:flex; flex-direction:column; align-items:center; gap:8px; padding:18px 8px; color:var(--jx-low); font-size:12px; }
@container (width < 1320px) {
  .jx-shot-locate .jx-current-word {display:none;}
}
.jx-shot-locate>span {max-width:96px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
@container (width < 700px) {
  .jx-index-toggle {display:inline-flex;}
  .jx-browser[data-expanded=false] .jx-shot-tools {padding-block:0;gap:0;border-bottom:0;}
  .jx-browser[data-expanded=false] .jx-shot-bar {border:0;}
  .jx-browser[data-expanded=false] :is(.jx-shot-search,.jx-shot-filters,.jx-shot-pages,.jx-shot-track,.jx-shot-empty) {display:none;}
  .jx-browser[data-expanded=true] .jx-shot-track {scroll-snap-type:x proximity;}
  .jx-browser .jx-shot-bar {padding-block:4px;}
  .jx-root .jx-shot-bar {flex-wrap:wrap;row-gap:4px;}
  .jx-browser .jx-shot-pages button {padding-inline:8px;}
}
@container (width < 365px) {
  .jx-browser .jx-shot-count {display:none;}
  .jx-browser .jx-shot-bar {padding-inline:8px;gap:4px;}
  .jx-browser .jx-shot-bar strong {font-size:12px;}
  .jx-browser .jx-shot-locate svg {display:none;}
}
@container (min-width:700px) {
  .jx-shot-track {flex:1;flex-direction:column;gap:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scroll-snap-type:none;padding:0;}
  .jx-shot-track>li {flex:0 0 auto;}
  .jx-shot-group {display:flex;align-items:center;justify-content:space-between;min-height:26px;padding:4px 12px;background:var(--jx-panel);border-bottom:1px solid var(--jx-rule);}
  .jx-shot-group strong {color:var(--jx-ink);font-weight:600;}
  .jx-shot-row,.jx-shot-row[data-current=true] {border:0;border-bottom:1px solid var(--jx-rule);border-radius:0;padding:8px 12px;gap:8px;min-height:94px;}
  .jx-shot-empty {margin:auto;}
}
`;
