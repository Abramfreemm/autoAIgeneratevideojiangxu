/* @jsxRuntime classic */
import * as React from 'react';
import type { ShelfEntry, ShelfKind, ShelfPage, ShelfQuery } from '../shared/archive.ts';
import type { StudioViewSnapshot } from '../shared/types.ts';
import { Glyph } from './Director.tsx';
import { clock } from './director-model.ts';

interface Props {
  view: StudioViewSnapshot;
  lang: 'zh' | 'en';
  busy: boolean;
  request: (args: ShelfQuery, signal?: AbortSignal) => Promise<ShelfPage>;
  open: (entry: ShelfEntry) => void;
  pick: () => void;
  setup: (file: string) => void;
  refresh: (targetPath?: string) => Promise<unknown>;
}
export function ArchivePage({ view, lang, busy, request, open, pick, setup, refresh }: Props) {
  const zh = lang === 'zh',
    t = (cn: string, en: string) => (zh ? cn : en);
  const [kind, setKind] = React.useState<ShelfKind | 'all'>('all');
  const [script, setScript] = React.useState(
    view.scripts.includes(view.options.script ?? '') ? view.options.script! : (view.scripts[0] ?? '')
  );
  const [query, setQuery] = React.useState('');
  const [filter, setFilter] = React.useState('');
  const [offset, setOffset] = React.useState(0);
  const [list, setList] = React.useState<ShelfPage>();
  const [version, setVersion] = React.useState(0);
  const [target, setTarget] = React.useState<{ entry: ShelfEntry; start: number }>();
  const [detail, setDetail] = React.useState<ShelfPage>();
  const [error, setError] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [writing, setWriting] = React.useState(false);
  const [deleting, setDeleting] = React.useState('');
  const lastButton = React.useRef<HTMLButtonElement | null>(null);
  const reader = React.useRef<HTMLElement>(null);
  const mounted = React.useRef(true);
  const label = {
    all: t('全部', 'All'),
    current: t('已有工程', 'Projects'),
    script: t('剧本原件', 'Scripts'),
    snapshot: t('历史快照', 'Snapshots')
  };
  const format = (n: number) =>
    new Date(n).toLocaleString(zh ? 'zh-CN' : 'en', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  React.useEffect(() => {
    const ctrl = new AbortController();
    setPending(true);
    setError('');
    setDetail(undefined);
    const args: ShelfQuery = target
      ? { action: 'read', kind: target.entry.kind, id: target.entry.id, offset: target.start }
      : { action: 'list', ...(kind === 'all' ? {} : { kind }), query: filter, offset };
    void request(args, ctrl.signal)
      .then((page) => {
        if (ctrl.signal.aborted) return;
        if (target) setDetail(page);
        else setList(page);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          setList(undefined);
          setDetail(undefined);
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setPending(false);
      });
    return () => ctrl.abort();
  }, [kind, filter, offset, version, target, request]);
  React.useLayoutEffect(() => {
    if (!target || !reader.current) return;
    reader.current.focus({ preventScroll: true });
    reader.current.scrollIntoView({ block: 'nearest' });
  }, [target, detail]);
  const disabled = busy || writing || pending || Boolean(deleting);
  function close() {
    setTarget(undefined);
    lastButton.current?.focus({ preventScroll: true });
  }
  function search(text: string) {
    setOffset(0);
    setFilter(text.trim());
    setTarget(undefined);
    setMessage('');
  }
  async function store(action: 'save' | 'store') {
    if (disabled) return;
    setWriting(true);
    setError('');
    setMessage('');
    try {
      const result = await request({
        action,
        workspaceDir: view.workspaceRoot,
        ...(action === 'save' ? { revision: view.plan?.revision } : { script })
      });
      if (!mounted.current) return;
      const record = result.entries[0]!;
      setKind(record.kind);
      setQuery('');
      setFilter('');
      setOffset(0);
      setTarget(undefined);
      setVersion((v) => v + 1);
      setMessage(
        `${label[record.kind]} · ${record.script} · ${t('已在本机保存，相同内容不重复存放', 'Saved locally. Identical copies are reused.')}`
      );
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setWriting(false);
    }
  }
  async function remove(entry: ShelfEntry) {
    if (disabled || entry.kind === 'script') return;
    const project = entry.kind === 'current';
    if (
      !window.confirm(
        project
          ? `从档案中删除项目「${entry.name}」及其快照/回执？\n本地剧本、图片和视频文件不会删除。`
          : '删除这条历史快照？当前工程不会受影响。'
      )
    )
      return;
    if (project && !window.confirm('删除项目档案后，面板中的该项目状态也会被清除。再次确认？')) return;
    setDeleting(entry.id);
    setError('');
    setMessage('');
    try {
      await request({ action: 'delete', kind: entry.kind, id: entry.id });
      if (project && entry.root === view.workspaceRoot) await refresh();
      if (!mounted.current) return;
      setTarget(undefined);
      setVersion((v) => v + 1);
      setMessage(project ? `已删除项目档案：${entry.name}` : '已删除历史快照');
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mounted.current) setDeleting('');
    }
  }
  const total = list?.total ?? 0;
  const pager = (at: number, size: number, count: number, move: (n: number) => void) => (
    <div className="jx-shelf-pager">
      <button
        type="button"
        className="jx-btn"
        aria-label={t('上一页', 'Previous page')}
        title={t('上一页', 'Previous page')}
        disabled={pending || at === 0}
        onClick={() => move(Math.max(0, at - size))}
      >
        <Glyph name="previous" />
      </button>
      <span>
        {Math.floor(at / size) + 1} / {Math.max(1, Math.ceil(count / size))}
      </span>
      <button
        type="button"
        className="jx-btn"
        aria-label={t('下一页', 'Next page')}
        title={t('下一页', 'Next page')}
        disabled={pending || at + size >= count}
        onClick={() => move(at + size)}
      >
        <Glyph name="next" />
      </button>
    </div>
  );
  return (
    <>
      <header className="jx-shelf-head">
        <div>
          <h2>
            <Glyph name="archive" size={23} />
            {t('剧本与历史工程', 'Scripts & history')}
          </h2>
          <p>
            {t(
              '从已有工程继续制作，或只读回看原稿和旧版。快照保存编排、手工稿和回执摘要，不复制成片。',
              'Projects open their current state. Read-only snapshots include edits and receipt summaries, not media.'
            )}
          </p>
        </div>
        <button type="button" className="jx-head-action jx-show" onClick={pick} disabled={disabled}>
          <Glyph name="setup" />
          {t('打开工程目录', 'Open folder')}
        </button>
      </header>
      <section className="jx-card jx-shelf-save">
        <div className="jx-shelf-source">
          <strong>
            {view.selectedProject
              ? `#${view.selectedProject.id} · ${view.selectedProject.name}`
              : t('当前工程', 'Current project')}
          </strong>
          <span className="jx-muted" title={view.workspaceRoot}>
            {view.workspaceRoot}
          </span>
        </div>
        <div className="jx-shelf-script">
          <select
            className="jx-select"
            aria-label={t('选择待存剧本', 'Choose a script')}
            value={script}
            onChange={(e) => setScript(e.currentTarget.value)}
            disabled={!view.scripts.length || disabled}
          >
            {!view.scripts.length && <option value="">{t('当前目录没有 TXT / DOCX', 'No TXT or DOCX here')}</option>}
            {view.scripts.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button
            className="jx-btn jx-btn-primary"
            type="button"
            onClick={() => void store('store')}
            disabled={disabled || !script || !view.scripts.includes(script)}
          >
            {t('存入剧本库', 'Store script')}
          </button>
        </div>
        <div className="jx-row jx-shelf-buttons">
          <button
            className="jx-btn"
            type="button"
            onClick={() => setup(script)}
            disabled={disabled || !view.scripts.includes(script)}
          >
            {t('用所选剧本去编排', 'Plan selected script')}
          </button>
          {view.plan && (
            <button
              type="button"
              className="jx-btn"
              title={view.plan.scriptName}
              onClick={() => void store('save')}
              disabled={disabled}
            >
              {t('保存当前快照', 'Save current snapshot')}
            </button>
          )}
        </div>
        {view.plan && (
          <p className="jx-muted jx-shelf-note">
            {t('快照对应已保存的编排：', 'Snapshots use the saved plan: ')}
            {view.plan.scriptName} · {view.plan.revision.slice(0, 8)}
            {t(
              '。选中的原件只用于存入剧本库或转到编排设置。',
              ' — selected files are only used for storage or planning.'
            )}
          </p>
        )}
      </section>
      <div className="jx-shelf-nav">
        <div className="jx-shelf-tabs" role="group" aria-label={t('档案类型', 'Archive type')}>
          {(['all', 'current', 'script', 'snapshot'] as const).map((k) => (
            <button
              key={k}
              className="jx-btn"
              type="button"
              aria-pressed={k === kind}
              disabled={disabled}
              onClick={() => {
                setKind(k);
                search(query);
              }}
            >
              {label[k]}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            search(query);
          }}
        >
          <input
            type="search"
            className="jx-input"
            value={query}
            placeholder={t('剧名、文件、项目号或版本号', 'Title, file, project or revision')}
            aria-label={t('查找档案', 'Search archive')}
            onChange={(e) => {
              setQuery(e.currentTarget.value);
              if (!e.currentTarget.value) search('');
            }}
          />
          <button type="submit" className="jx-btn" disabled={disabled}>
            {t('查找', 'Search')}
          </button>
          <button
            type="button"
            className="jx-btn"
            title={t('刷新档案', 'Refresh')}
            aria-label={t('刷新档案', 'Refresh')}
            disabled={disabled}
            onClick={() => {
              search(query);
              setVersion((v) => v + 1);
            }}
          >
            <Glyph name="reload" />
          </button>
        </form>
      </div>
      {view.connection.status !== 'connected' && (
        <p className="jx-note jx-warn">
          {t(
            '仅列出可验证归属的记录。登录原账号后可查看对应平台工程。',
            'Sign in to the original account for its linked projects.'
          )}
        </p>
      )}
      {error && (
        <div role="alert" className="jx-note jx-warn">
          {error}
        </div>
      )}
      {(message || pending || writing) && (
        <p className="jx-note" role="status">
          {writing ? t('正在保存副本…', 'Saving…') : pending ? t('正在读取档案…', 'Reading…') : message}
        </p>
      )}
      {list && list.unreadable > 0 && (
        <p className="jx-warn">
          {t('有记录无法读取，已跳过：', 'Unreadable records skipped: ')}
          {list.unreadable}
        </p>
      )}
      <div className="jx-shelf-layout" data-reading={!!target}>
        <section className="jx-card jx-shelf-list" aria-busy={pending && !target}>
          <div className="jx-row jx-between">
            <strong>
              {label[kind]} · {total}
            </strong>
            {total > 18 &&
              pager(offset, 18, total, (n) => {
                setTarget(undefined);
                setOffset(n);
              })}
          </div>
          {!pending && list && !list.entries.length && (
            <div className="jx-empty jx-shelf-empty">
              <Glyph name="script" size={28} />
              <p>
                {filter
                  ? t('没有匹配的记录', 'No matches')
                  : kind === 'script'
                    ? t('选择上方剧本，点「存入剧本库」保留原件副本。', 'Choose a script above to keep a copy.')
                    : kind === 'snapshot'
                      ? t(
                          '当前工程保存快照或更新版本后，旧稿会出现在这里。',
                          'Save a snapshot or update a plan to keep its previous version.'
                        )
                      : t('尚无工程，先打开剧本所在目录。', 'Open your script folder to begin.')}
              </p>
              {filter && (
                <button
                  type="button"
                  className="jx-btn"
                  onClick={() => {
                    setQuery('');
                    search('');
                  }}
                >
                  {t('清除搜索', 'Clear search')}
                </button>
              )}
            </div>
          )}
          {list?.entries.map((e) => (
            <article key={e.id} className="jx-shelf-item" data-kind={e.kind} data-active={target?.entry.id === e.id}>
              <div className="jx-shelf-icon">
                <Glyph name={e.kind === 'current' ? 'setup' : e.kind === 'script' ? 'script' : 'archive'} size={21} />
              </div>
              <div className="jx-shelf-main">
                <div className="jx-shelf-tags">
                  <b>{label[e.kind]}</b>
                  {e.projectId && <span>#{e.projectId}</span>}
                  {e.kind === 'current' && e.root === view.workspaceRoot && (
                    <span className="jx-ok">{t('已打开', 'Active')}</span>
                  )}
                  <time>{format(e.updatedAt)}</time>
                </div>
                <h3 title={e.name}>{e.script}</h3>
                <div className="jx-muted" title={e.root}>
                  {e.root}
                </div>
                <div className="jx-shelf-tags">
                  {e.kind === 'script' ? (
                    <span>
                      {Math.ceil((e.bytes ?? 0) / 1024)} KiB · {e.digest.slice(0, 10)}
                    </span>
                  ) : (
                    <>
                      <span>
                        {e.episodes}
                        {t(' 集', ' ep')} · {e.shots}
                        {t(' 段', ' shots')} · {clock(e.seconds)}
                      </span>
                      <span>
                        {t('手工稿', 'Edits')} {e.edits}
                      </span>
                      <span>
                        {t('项目回执', 'Project receipts')} {e.receipts}
                      </span>
                      {e.issues > 0 && (
                        <span className="jx-warn">
                          {t('阻塞', 'Blocked')} {e.issues}
                        </span>
                      )}
                      <code title={e.revision}>{e.revision?.slice(0, 8)}</code>
                    </>
                  )}
                </div>
              </div>
              <div className="jx-row jx-shelf-actions">
                <button
                  type="button"
                  className="jx-btn"
                  aria-pressed={target?.entry.id === e.id}
                  disabled={disabled}
                  onClick={(evt) => {
                    lastButton.current = evt.currentTarget;
                    setTarget({ entry: e, start: 0 });
                    setMessage('');
                  }}
                >
                  {e.kind === 'script' ? t('阅读', 'Read') : t('回看', 'Review')}
                </button>
                {e.kind === 'current' && (
                  <button type="button" className="jx-btn jx-btn-primary" disabled={disabled} onClick={() => open(e)}>
                    {t('继续制作', 'Continue')}
                  </button>
                )}
                {(e.kind === 'current' || e.kind === 'snapshot') && (
                  <button type="button" className="jx-btn" disabled={disabled} onClick={() => remove(e)}>
                    {e.kind === 'current' ? t('删除项目', 'Delete project') : t('删除快照', 'Delete snapshot')}
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
        {target && (
          <aside
            className="jx-card jx-shelf-reader"
            ref={reader}
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                close();
              }
            }}
          >
            <div className="jx-row jx-between">
              <b className="jx-ok">
                {t('只读', 'Read only')} · {label[target.entry.kind]}
              </b>
              <button type="button" className="jx-btn" onClick={close}>
                {t('关闭', 'Close')}
              </button>
            </div>
            <h3>{target.entry.script}</h3>
            <p className="jx-muted">
              {target.entry.name} · {target.entry.revision ?? target.entry.digest.slice(0, 12)}
            </p>
            {detail && (
              <>
                <div className="jx-row jx-between">
                  <span>
                    {detail.total}
                    {target.entry.kind === 'script' ? t(' 行', ' lines') : t(' 段', ' shots')}
                  </span>
                  {pager(detail.offset, target.entry.kind === 'script' ? 40 : 5, detail.total, (start) =>
                    setTarget({ ...target, start })
                  )}
                </div>
                <div key={target.entry.id + detail.offset} className="jx-shelf-paper" tabIndex={0}>
                  {detail.rows?.map((r) =>
                    target.entry.kind === 'script' ? (
                      <div className="jx-shelf-line" key={r.id}>
                        <small>{r.id}</small>
                        <span>{r.source}</span>
                      </div>
                    ) : (
                      <article key={r.id}>
                        <h4>
                          {r.id} · {r.heading} · {r.duration}s
                        </h4>
                        <p>{r.source}</p>
                        <details>
                          <summary>{t('分镜正文和图序', 'Direction and references')}</summary>
                          <p>{r.direction}</p>
                          {r.assets?.map((a, i) => (
                            <p className="jx-muted" key={i}>
                              {i + 1}. {a}
                            </p>
                          ))}
                        </details>
                        {r.issues?.map((msg, i) => (
                          <p key={i} className="jx-warn">
                            {msg}
                          </p>
                        ))}
                        {r.receipts?.map((job, i) => (
                          <p key={i} className="jx-muted">
                            {job.matching ? t('本版', 'This version') : t('其他版本', 'Other version')} ·{' '}
                            {job.taskId ?? '—'} · {job.status}
                          </p>
                        ))}
                      </article>
                    )
                  )}
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </>
  );
}
