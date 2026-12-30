/* @jsxRuntime classic */
import * as React from 'react';
import type { CatalogAsset, ShotPlan, ResolvedReference, StudioViewSnapshot } from '../shared/types.ts';
import type { Translate } from './translations.ts';
import { AssetThumb } from './Thumbnails.tsx';
import {
  suggestions,
  scriptLines,
  pickerOptions,
  clock,
  omittedSlots,
  shotStrip,
  monitorIndex,
  takeSummary
} from './director-model.ts';

const paths = {
  archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  setup: 'M3 6h7l2 2h9v12H3zM6 3h6l2 2h5',
  library: 'M3 4h18v16H3zM3 16l5-5 4 4 4-5 5 6M8 8h.01',
  board: 'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10',
  production: 'M3 6h12M3 12h9M3 18h9M16 11l6 4-6 4z',
  delivery: 'M4 3h16v18H4zM10 8l6 4-6 4z',
  screen: 'M2 4h20v13H2zM12 17v4M7 21h10M10 8l5 2.5-5 2.5z',
  empty: 'M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M8 12h8M12 8v8',
  reload: 'M20 5v5h-5M20 10a8.2 8.2 0 1 0-.7 6',
  back: 'M10 5L3 12l7 7M3 12h18',
  focus: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M9 12h6m-3-3v6',
  people: 'M15.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM5 20v-2a7 5 0 0 1 14 0v2',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  previous: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  script: 'M4 4h16v16H4zM8 8h8m-8 4h8m-8 4h4',
  check: 'M4 12l5 5 11-11',
  adjust: 'M3 7h5m4 0h9M3 17h10m4 0h4M8 5h4v4H8zM13 15h4v4h-4z'
};
export function Glyph({ name, size = 17 }: { name: keyof typeof paths; size?: number }) {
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
export function Mark() {
  return (
    <svg width="35" height="35" viewBox="0 0 36 36" aria-hidden="true" fill="none">
      <path d="M3 5h15L9 20H3zM12 31l9-15h12L24 31z" fill="var(--jx-mint)" />
      <path d="M21 5h12L3 31l9-15z" fill="var(--jx-gold)" />
    </svg>
  );
}
export type Page = 'archive' | 'setup' | 'library' | 'board' | 'production' | 'delivery';
const nav = ['archive', 'setup', 'library', 'board', 'production', 'delivery'] as const;
export function Header({
  view,
  t,
  page,
  go,
  review,
  setReview,
  busy,
  dirty,
  success,
  ready,
  refresh,
  returnChat
}: {
  view: StudioViewSnapshot;
  t: Translate;
  page: Page;
  go: (p: Page) => void;
  review: boolean;
  setReview: (on: boolean) => void;
  busy: boolean;
  dirty: boolean;
  success: number;
  ready: number;
  refresh: () => void;
  returnChat?: () => void;
}) {
  const rows = view.plan?.shots ?? [];
  const counts = {
    archive: undefined,
    setup: undefined,
    library: view.plan?.assetsCatalog.length,
    board: rows.length || undefined,
    production: undefined,
    delivery: view.jobs.length || undefined
  };
  const title = view.selectedProject?.name || view.plan?.scriptName || t('workSpace');
  const connected = view.connection.status === 'connected';
  return (
    <header className="jx-mast">
      <div className="jx-mast-band">
        <div className="jx-headline">
          <div className="jx-brand-group">
            <div className="jx-signature">
              <Mark />
              <div>
                <b>匠序</b>
                <span>JIANGXU</span>
              </div>
            </div>
            {!review && (
              <div className="jx-net" data-online={connected}>
                <i />
                {connected ? t(view.connection.server === 'production' ? 'online' : 'sandbox') : t('disconnected')}
                {connected && view.connection.points != null && (
                  <strong>{view.connection.points.toLocaleString()} pts</strong>
                )}
              </div>
            )}
          </div>
          <div className="jx-project">
            <h2 title={title}>{title}</h2>
            <div>
              {view.selectedProject && <span>#{view.selectedProject.id}</span>}
              {view.plan && <span title={view.plan.scriptName}>{view.plan.scriptName}</span>}
              {review && <b>{t('reviewOnly')}</b>}
            </div>
          </div>
          <div className="jx-headtools">
            {!review && (
              <button
                type="button"
                className="jx-head-action"
                disabled={busy || dirty}
                title={t('toolReload')}
                aria-label={t('readSaved')}
                onClick={refresh}
              >
                <Glyph name="reload" />
              </button>
            )}
            {(review || rows.length > 0) && (
              <button
                type="button"
                className="jx-head-action jx-show"
                disabled={busy || dirty}
                aria-pressed={review}
                onClick={() => setReview(!review)}
              >
                <Glyph name="screen" />
                {review ? t('leaveScreen') : t('screen')}
              </button>
            )}
            {!review && returnChat && (
              <button
                type="button"
                className="jx-head-action"
                title={t('returnChat')}
                aria-label={t('returnChat')}
                disabled={busy || dirty}
                onClick={returnChat}
              >
                <Glyph name="back" />
                <span>{t('returnChat')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
      {!review && (
        <div className="jx-navbar">
          <nav className="jx-nav" aria-label={t('workflow')}>
            {nav.map((p) => (
              <button
                type="button"
                title={t(p)}
                aria-label={t(p)}
                key={p}
                aria-current={p === page ? 'page' : undefined}
                disabled={busy}
                onClick={() => go(p)}
              >
                <Glyph name={p} />
                <span>{p === 'archive' ? t('archiveHome') : t(p)}</span>
                <span className="jx-short">{t(`${p}Home`)}</span>
                {counts[p] !== undefined && <small>{counts[p]}</small>}
              </button>
            ))}
          </nav>
          {!!rows.length && (
            <div className="jx-overview" aria-label={t('overview')}>
              <span className="jx-runtime" title={t('totalRuntime')}>
                <Glyph name="clock" size={14} />
                {t('totalRuntime')} <b>{clock(rows.reduce((v, s) => v + s.duration, 0))}</b>
              </span>
              <span className="jx-progress-group">
                <span>
                  {t('ready')} <b>{ready}</b>
                </span>
                <span>
                  {t('succeeded')}{' '}
                  <b>
                    {success}/{rows.length}
                  </b>
                </span>
                <span className="jx-meter" aria-hidden="true">
                  <i style={{ width: `${(100 * success) / rows.length}%` }} />
                </span>
              </span>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

export function ProjectShelf({
  view,
  onLoad,
  pick,
  busy,
  t
}: {
  view: StudioViewSnapshot;
  onLoad: (path: string) => void;
  pick: () => void;
  busy: boolean;
  t: Translate;
}) {
  const entries = view.recent ?? [];
  return (
    <section className="jx-start">
      <div className="jx-start-brand">
        <div className="jx-kicker">JIANGXU &nbsp; / &nbsp; STUDIO</div>
        <h2>{t('startHere')}</h2>
        <p>{t('startHint')}</p>
        <button type="button" className="jx-head-action jx-show" onClick={pick} disabled={busy}>
          <Glyph name="setup" />
          {t('pickFolder')}
        </button>
      </div>
      {entries.length > 0 ? (
        <div className="jx-shortcuts">
          {entries.map((p, i) => (
            <button type="button" key={p.path} title={p.path} disabled={busy} onClick={() => onLoad(p.path)}>
              <span className="jx-project-no">{String(i + 1).padStart(2, '0')}</span>
              <span>
                <strong>{p.script}</strong>
                <small>
                  #{p.projectId} · {p.shots} {t('shotTotal')} · {p.path.split(/[\\/]/).pop()}
                </small>
              </span>
              <Glyph name="next" />
            </button>
          ))}
        </div>
      ) : (
        <svg className="jx-start-art" viewBox="0 0 390 178" aria-hidden="true" fill="none">
          <g stroke="currentColor" opacity=".24">
            <path d="M14 30h364M14 89h364M14 148h364M80 12v154m121-154v154M320 12v154" />
            <circle cx="200" cy="89" r="77" />
            <circle cx="200" cy="89" r="53" />
          </g>
          <path stroke="var(--jx-mint)" strokeWidth="3" d="M38 56V32h25m275 0h24v24M38 121v25h25m275 0h24v-25" />
          <path d="M185 61v56l47-28z" fill="var(--jx-gold)" />
        </svg>
      )}
    </section>
  );
}

export function ShotHeading({
  shot,
  t,
  prev,
  next,
  first,
  last,
  disabled,
  review,
  status,
  dirty
}: {
  shot: ShotPlan;
  t: Translate;
  prev: () => void;
  next: () => void;
  first: boolean;
  last: boolean;
  disabled: boolean;
  review: boolean;
  status: ReturnType<ReturnType<typeof import('./production.ts').productionState>['statusOf']>;
  dirty: boolean;
}) {
  const tone = dirty
    ? 'warn'
    : status === 'done' || status === 'ready'
      ? 'ok'
      : status === 'running'
        ? 'active'
        : status === 'tail'
          ? 'wait'
          : status === 'failed' || status === 'blocked'
            ? 'error'
            : 'warn';
  return (
    <header className="jx-slate">
      <div className="jx-slug">
        <b>{shot.id}</b>
        <small>{clock(shot.duration)}</small>
      </div>
      <div className="jx-slate-name">
        <h3 title={shot.heading}>
          <span>{shot.place || shot.heading || t('sceneFallback')}</span>
          {shot.timeOfDay && <em>{shot.timeOfDay}</em>}
        </h3>
        <span>
          {review
            ? t('noEdits')
            : [shot.modelName, shot.modelParams?.aspect_ratio, shot.modelParams?.resolution]
                .filter(Boolean)
                .join('  ·  ') || shot.heading}
        </span>
      </div>
      <div className="jx-shot-actions">
        {!review && (
          <span className="jx-state" data-tone={tone}>
            {t(dirty ? 'autoSaveOff' : status === 'tail' ? 'tailStatus' : status)}
          </span>
        )}
        <div className="jx-steppers">
          {(['previous', 'next'] as const).map((dir, i) => (
            <button
              type="button"
              aria-label={t(i ? 'nextShot' : 'prevShot')}
              title={t(i ? 'nextShot' : 'prevShot')}
              disabled={disabled || (i ? last : first)}
              key={dir}
              onClick={i ? next : prev}
            >
              <Glyph name={dir} />
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}

type Media = Pick<ResolvedReference, 'label' | 'url' | 'localPath' | 'digest'>;
const kindKey = {
  character: 'cast',
  scene: 'location',
  item: 'prop',
  reference: 'other',
  tail_frame: 'frame',
  blocking_plate: 'mannequin'
} as const;
export function ReferenceWall({
  shot,
  catalog,
  open,
  bind,
  disabled,
  review,
  t,
  tools
}: {
  shot: ShotPlan;
  catalog: CatalogAsset[];
  open: (asset: Media) => void;
  bind: (slot: string, key: string) => void;
  disabled: boolean;
  review: boolean;
  t: Translate;
  tools?: React.ReactNode;
}) {
  const cards = React.useMemo(() => shotStrip(shot, catalog), [shot, catalog]);
  const [focus, setFocus] = React.useState(() => monitorIndex(cards));
  const [pick, setPick] = React.useState<number | null>(null);
  const [query, setQuery] = React.useState('');
  const [limit, setLimit] = React.useState(12);
  const selected = pick === null ? undefined : shot.references[pick];
  const current = cards[focus];
  const rail = React.useRef<HTMLDivElement>(null);
  const picker = React.useRef<HTMLDivElement>(null);
  const filled = cards.filter((x) => x.image);
  const skipped = omittedSlots(shot);
  const bound = cards.filter((x) => x.bound).length;
  const options = React.useMemo(() => {
    if (!selected || selected.locked || review) return [];
    const recommended = new Set(suggestions(shot, selected, catalog).map((a) => a.refKey));
    const keys = new Set(selected.choices);
    const score = (a: CatalogAsset) => (recommended.has(a.refKey) ? 0 : keys.has(a.refKey) ? 1 : 2);
    const sorted = catalog
      .filter(
        (a) =>
          (a.kind === selected.kind || (a.kind === 'reference' && a.source === 'local') || keys.has(a.refKey)) &&
          `${a.label} ${a.refKey} ${a.baseName}`.toLowerCase().includes(query.trim().toLowerCase())
      )
      .sort((a, b) => score(a) - score(b));
    // One picture copied to both cloud and local appears as two identical tiles
    // with different source labels. Keep a single tile; keep the bound one if
    // present, otherwise prefer cloud (faster thumbnail, no upload needed).
    return pickerOptions(sorted, selected.refKey, shot.scene);
  }, [selected, shot, catalog, query, review]);
  React.useLayoutEffect(() => {
    const viewport = rail.current;
    const item = viewport?.children[focus] as HTMLElement | undefined;
    if (!viewport || !item) return;
    const center = () => {
      if (viewport.clientWidth > 0 && viewport.scrollWidth > viewport.clientWidth) {
        viewport.scrollLeft = item.offsetLeft + (item.offsetWidth - viewport.clientWidth) / 2;
      }
    };
    center();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(center);
    observer.observe(viewport);
    observer.observe(item);
    return () => observer.disconnect();
  }, [focus, review]);
  React.useEffect(() => {
    if (pick !== null && !review) picker.current?.scrollIntoView({ block: 'nearest' });
  }, [pick, review]);
  function toggle(index: number) {
    setFocus(index);
    setPick(pick === index ? null : index);
    setQuery('');
    setLimit(12);
  }
  function step(direction: number) {
    const i = filled.findIndex((c) => c.index === focus);
    const next =
      i < 0 ? (direction === 1 ? filled[0] : filled.at(-1)) : filled[(i + direction + filled.length) % filled.length];
    if (next) {
      setFocus(next.index);
      setPick(null);
    }
  }
  function enlarge(card: (typeof cards)[number]) {
    if (card.image)
      open({
        ...card.image,
        label: `${shot.id} · ${card.ref.slotKey} / ${card.bound ? '' : t('candidates') + ' · '}${card.image.label}`
      });
  }
  return (
    <section className="jx-wall" aria-label={t('refs')}>
      <section className="jx-monitor" aria-label={t('stageView')}>
        <header>
          <span className="jx-monitor-label">
            <i />
            {t('stageView')}
          </span>
          <span className="jx-monitor-meta">
            {current &&
              `${String(focus + 1).padStart(2, '0')}  /  ${String(cards.length).padStart(2, '0')}  ·  ${t(kindKey[current.ref.kind])}`}
          </span>
          {current?.image && (
            <button type="button" aria-label={t('fullscreen')} title={t('fullscreen')} onClick={() => enlarge(current)}>
              <Glyph name="focus" />
            </button>
          )}
        </header>
        <div className="jx-screen-frame">
          {current?.image ? (
            <AssetThumb
              monitor
              asset={current.image}
              alt={`${current.bound ? t('bound') : t('candidates')} · ${current.image.label}`}
              onOpen={() => enlarge(current)}
              className="jx-feature"
            />
          ) : (
            <div className="jx-empty-frame">
              <Glyph name="empty" size={36} />
              <strong>{current?.ref.name}</strong>
              {current?.ref.kind === 'tail_frame' ? t('waitingFrame') : t('emptyShot')}
            </div>
          )}
        </div>
        <footer>
          {current && (
            <>
              <span className="jx-cue" data-bound={current.bound}>
                {current.bound ? t('bound') : current.image ? t('candidates') : t('unbound')}
              </span>
              <strong title={current.image?.label || current.ref.slotKey}>
                {[current.ref.name, current.ref.state].filter(Boolean).join(' · ')}
              </strong>
            </>
          )}
          {(filled.length > 1 || (!current?.image && filled.length > 0)) && (
            <div className="jx-steppers">
              <button type="button" title={t('previousImage')} aria-label={t('previousImage')} onClick={() => step(-1)}>
                <Glyph name="previous" />
              </button>
              <button type="button" title={t('nextImage')} aria-label={t('nextImage')} onClick={() => step(1)}>
                <Glyph name="next" />
              </button>
            </div>
          )}
        </footer>
      </section>
      <div
        className="jx-bins"
        data-compact={cards.length < 4}
        style={{ '--jx-count': Math.max(1, cards.length) } as React.CSSProperties}
      >
        <header className="jx-bin-head">
          <strong>
            {t('refs')}{' '}
            <span className="jx-numeric">
              {bound}/{cards.length + skipped.length}
            </span>
          </strong>
          <span className="jx-muted">{t('slotHint')}</span>
          {!review && tools}
        </header>
        {skipped.length > 0 && (
          <div className="jx-note jx-warn">
            {t('omitted')} · {skipped.join(' / ')}
            {!review && <p>{t('omittedHint')}</p>}
          </div>
        )}
        {!cards.length && <div className="jx-muted">{t('noImage')}</div>}
        <div className="jx-reel" ref={rail} aria-label={t('refs')} role="group">
          {cards.map((card) => {
            const { ref, index, image, bound: used } = card;
            const caption =
              ref.kind === 'tail_frame'
                ? t('waitFrame')
                : ref.confidence === 'ambiguous'
                  ? t('ambiguous')
                  : t('unbound');
            return (
              <article
                key={`${ref.slotKey}:${index}`}
                className="jx-cell"
                data-kind={ref.kind}
                data-focused={focus === index}
              >
                <div className="jx-cell-photo">
                  {image ? (
                    <AssetThumb
                      asset={image}
                      alt={`${index + 1} · ${ref.name} · ${used ? image.label : t('candidates')}`}
                      onOpen={() => enlarge(card)}
                    />
                  ) : (
                    <div className="jx-slot-blank">
                      <Glyph name={ref.kind === 'character' ? 'people' : 'empty'} />
                      {caption}
                    </div>
                  )}
                  <span className="jx-kind">
                    {String(index + 1).padStart(2, '0')} {t(kindKey[ref.kind])}
                  </span>
                  {!used && image && <span className="jx-suggest">{t('candidates')}</span>}
                </div>
                <div className="jx-cell-foot">
                  <button
                    type="button"
                    className="jx-cell-name"
                    title={`${t('focusImage')} · ${image?.label || ref.name}`}
                    aria-pressed={focus === index}
                    disabled={!image}
                    onClick={() => {
                      setFocus(index);
                      setPick(null);
                    }}
                  >
                    {ref.name}
                    {ref.slotKey.match(/（闪回\d+）$/)?.[0]}
                  </button>
                  {!review && !ref.locked && (
                    <button
                      type="button"
                      className="jx-swap"
                      aria-expanded={pick === index}
                      disabled={disabled}
                      onClick={() => toggle(index)}
                    >
                      {pick === index ? t('close') : used ? t('changeImage') : t('chooseImage')}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>
      {!review && selected && (
        <div className="jx-picker" ref={picker}>
          <div className="jx-row">
            <strong>
              {t('pickerTitle')} · {selected.slotKey}
            </strong>
            <input
              type="search"
              className="jx-input jx-grow"
              placeholder={t('searchImages')}
              aria-label={t('searchImages')}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(12);
              }}
            />
            <button type="button" className="jx-btn" disabled={disabled} onClick={() => bind(selected.slotKey, '')}>
              {t('autoMatch')}
            </button>
            <button type="button" className="jx-btn" onClick={() => setPick(null)}>
              {t('close')}
            </button>
          </div>
          <div className="jx-muted">{t('bindNote')}</div>
          <div className="jx-gallery">
            {options.slice(0, limit).map((a) => (
              <div key={a.refKey} className="jx-tile">
                <AssetThumb
                  asset={a}
                  alt={a.label}
                  onOpen={() => open({ ...a, label: `${t('pickerTitle')} · ${a.label}` })}
                />
                <strong title={a.refKey}>{a.label}</strong>
                <small className="jx-muted" title={a.refKey}>
                  {a.source === 'local' ? t('onDisk') : t('cloudImage')} · {a.localPath || a.id}
                </small>
                <button
                  type="button"
                  className="jx-btn"
                  disabled={disabled || a.refKey === selected.refKey}
                  onClick={() => bind(selected.slotKey, a.refKey)}
                >
                  {a.refKey === selected.refKey ? t('inUse') : t('applyImage')}
                </button>
              </div>
            ))}
          </div>
          {!options.length && <p>{t('noMatchImage')}</p>}
          {options.length > limit && (
            <button type="button" className="jx-btn" onClick={() => setLimit((n) => n + 12)}>
              {t('moreImages')} · {options.length - limit}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function Notes({
  shot,
  t,
  stage,
  review,
  editor
}: {
  shot: ShotPlan;
  t: Translate;
  stage: React.ReactNode;
  review: boolean;
  editor?: React.ReactNode;
}) {
  const [tab, setTab] = React.useState<'rawScript' | 'timingNotes' | 'placement'>('timingNotes');
  const lines = (text: string) =>
    scriptLines(text).map(({ speaker, text }, i) => {
      const time = /^(\d+(?:\.\d+)?\s*[-–—~至]\s*\d+(?:\.\d+)?\s*(?:秒|s))\s*/.exec(text);
      return (
        <p key={i} data-speech={!!speaker}>
          {speaker && <b>{speaker}</b>}
          {time && <time>{time[1]}</time>}
          {time ? text.slice(time[0].length) : text}
        </p>
      );
    });
  return (
    <aside className="jx-notes">
      <div className="jx-tabs" role="group" aria-label={t('directPanel')}>
        {(['rawScript', 'timingNotes', 'placement'] as const).map((v, i) => (
          <button type="button" aria-pressed={tab === v} onClick={() => setTab(v)} key={v}>
            <Glyph name={i === 0 ? 'script' : i === 1 ? 'board' : 'people'} size={15} />
            {t(v)}
          </button>
        ))}
      </div>
      {tab === 'placement' ? (
        stage
      ) : (
        <>
          <div className="jx-paper" hidden={tab !== 'rawScript'} tabIndex={tab === 'rawScript' ? 0 : undefined}>
            {lines(shot.source)}
          </div>
          <div className="jx-paper" hidden={tab !== 'timingNotes'} tabIndex={tab === 'timingNotes' ? 0 : undefined}>
            {editor ?? lines(shot.direction)}
          </div>
        </>
      )}
      <div className="jx-note-foot">
        <span>{t('rawHint')}</span>
        <strong>{shot.id}</strong>
      </div>
    </aside>
  );
}

export function EpisodeStrip({
  rows,
  activeIdx,
  choose,
  t,
  disabled,
  success
}: {
  rows: ShotPlan[];
  activeIdx: number;
  choose: (i: number) => void;
  t: Translate;
  disabled: boolean;
  success: Set<string>;
}) {
  const strip = React.useRef<HTMLDivElement>(null);
  const current = React.useRef<HTMLButtonElement>(null);
  const shots = React.useMemo(() => takeSummary(rows, activeIdx, success), [rows, activeIdx, success]);
  React.useLayoutEffect(() => {
    const bar = strip.current,
      btn = current.current;
    if (!bar || !btn) return;
    const center = () => {
      if (bar.clientWidth > 0) bar.scrollLeft = btn.offsetLeft - (bar.clientWidth - btn.offsetWidth) / 2;
    };
    center();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(center);
    observer.observe(bar);
    observer.observe(btn);
    return () => observer.disconnect();
  }, [activeIdx, rows]);
  if (!shots.length) return null;
  return (
    <div className="jx-cutlist">
      <div className="jx-cuthead">
        <strong>{t('episodeLabel')}</strong>
        <span>{shots.length}</span>
      </div>
      <div className="jx-cuts" ref={strip}>
        {shots.map((s) => (
          <button
            key={s.id}
            type="button"
            disabled={disabled}
            data-tone={s.tone}
            aria-current={s.index === activeIdx ? 'step' : undefined}
            ref={s.index === activeIdx ? current : undefined}
            style={{ width: Math.max(76, Math.min(146, 50 + s.duration * 2)) }}
            onClick={() => choose(s.index)}
            title={`${s.id} · ${s.duration}s · ${s.place}`}
          >
            <b>{s.id}</b>
            <span>{s.duration}s</span>
          </button>
        ))}
      </div>
      <span className="jx-cut-total" title={t('timing')}>
        <Glyph name="clock" size={14} />
        {clock(shots.reduce((n, r) => n + r.duration, 0))}
      </span>
    </div>
  );
}
