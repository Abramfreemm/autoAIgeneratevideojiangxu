/** @jsxRuntime classic */
import * as React from 'react';
import type { VideoJobRecord, ShotPlan } from '../shared/types.ts';
import { isTrustedMediaUrl } from '../shared/media-domains.ts';
import { isBound } from './director-model.ts';
import { labels, type Translate } from './translations.ts';

export interface JobReport {
  summary: string;
  errors: string[];
}
interface Props {
  dirty: boolean;
  pollState: string;
  jobs: VideoJobRecord[];
  rows: ShotPlan[];
  busy: boolean;
  retryCount: number;
  onRetry: () => void;
  onSync: (extract: boolean) => void;
  onReconcile: () => void;
  onDownload: (ids: string[]) => void;
  outputDir: string;
  auto: boolean;
  setAuto: (enabled: boolean) => void;
  autoTail: boolean;
  setAutoTail: (enabled: boolean) => void;
  pollError: string;
  lastCheck: string;
  report: JobReport | null;
  t: Translate;
  lang?: 'zh' | 'en';
}

const paths = {
  all: 'M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4M7 12h10',
  unknown: 'M12 3l10 18H2zM12 9v5m0 3v.1',
  active: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  done: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 12l3 3 5-6',
  failed: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9 9l6 6M9 15l6-6',
  sync: 'M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-15-2M4 14a8 8 0 0 0 15 2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  tail: 'M3 4h18v16H3zM8 13l4-4 4 4M12 9v8',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  watch: 'M6 4v16l14-8z',
  earlier: 'M3 4v6h6M3 10a9 9 0 1 1 1 7M12 7v5l3 2',
  local: 'M3 5h7l2 2h9v13H3zM3 10h18',
  superseded: 'M20 5v5h-5M20 10a8.2 8.2 0 1 0-.7 6'
};
function icon(name: keyof typeof paths, size = 16) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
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

const sections = ['unknown', 'active', 'failed', 'superseded', 'done'] as const;
type Group = (typeof sections)[number];
type Version = 'all' | 'current' | 'earlier';
const groupFor = {
  submission_unknown: 'unknown',
  preparing_references: 'active',
  pending: 'active',
  processing: 'active',
  failed: 'failed',
  rejected: 'failed',
  succeeded: 'done'
} as const satisfies Record<VideoJobRecord['status'], Group>;

// The receipt is a snapshot. Never infer a specific asset change from a different lineage alone.
function History({ job, shot, zh }: { job: VideoJobRecord; shot?: ShotPlan; zh: boolean }) {
  const [open, setOpen] = React.useState(false);
  if (!shot)
    return <div className="jx-jobs-history">{zh ? '当前镜头表中没有此段。' : 'Not in the current shot list.'}</div>;
  const promptChanged = !!job.prompt && !!shot.prompt && job.prompt !== shot.prompt;
  const bound = shot.references.filter(isBound).length;
  const changes = [
    job.modelCode !== shot.modelCode && `${zh ? '模型' : 'Model'} ${job.modelCode || '—'} → ${shot.modelCode || '—'}`,
    job.duration !== shot.duration && `${zh ? '时长' : 'Duration'} ${job.duration}s → ${shot.duration}s`,
    job.referenceUrls &&
      job.referenceUrls.length !== bound &&
      `${zh ? '参考图数' : 'Images'} ${job.referenceUrls.length} → ${bound}`
  ].filter(Boolean);
  return (
    <div className="jx-jobs-history">
      {changes.length > 0 && <div>{changes.join(' · ')}</div>}
      {!changes.length &&
        !promptChanged &&
        (zh ? '与当前镜头的版本标识不同。' : 'The shot version differs from the current plan.')}
      {promptChanged && (
        <details onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>{zh ? '提示词已变化 · 对比' : 'Prompt changed · Compare'}</summary>
          {open && (
            <div className="jx-jobs-compare">
              <div>
                <strong>{zh ? '回执记录' : 'Receipt'}</strong>
                <pre tabIndex={0}>{job.prompt}</pre>
              </div>
              <div>
                <strong>{zh ? '当前编排' : 'Current plan'}</strong>
                <pre tabIndex={0}>{shot.prompt}</pre>
              </div>
            </div>
          )}
        </details>
      )}
    </div>
  );
}

function indexReceipts(jobs: VideoJobRecord[], rows: ShotPlan[]) {
  const byId = new Map(rows.map((s) => [s.id, s]));
  const ready: string[] = [];
  let earlierCount = 0,
    unconfirmed = 0;
  const entries: Array<{
    job: VideoJobRecord;
    shot: ShotPlan | undefined;
    earlier: boolean;
    media: string | undefined;
    text: string;
    group: Group;
    superseded: boolean;
  }> = jobs.map((job) => {
    const shot = byId.get(job.shotId);
    const earlier = !shot || shot.lineage !== job.lineage;
    const media =
      job.status === 'succeeded' && job.videoUrl && isTrustedMediaUrl(job.videoUrl) ? job.videoUrl : undefined;
    if (media) ready.push(job.requestId);
    if (earlier) earlierCount++;
    if (job.status === 'submission_unknown') unconfirmed++;
    const text = [
      job.shotId,
      job.scene,
      job.taskName,
      job.snippetName,
      job.taskId && `#${job.taskId}`,
      job.requestId,
      job.modelCode
    ]
      .join(' ')
      .normalize('NFKC')
      .toLowerCase();
    const group: Group = groupFor[job.status];
    return { job, shot, earlier, media, text, group: group as Group, superseded: false };
  });
  // A failed or rejected attempt is superseded once a newer attempt for the same
  // shot and version succeeded: keep the history, but stop showing it as a failure.
  const successAt = new Map<string, number>();
  const timeOf = (job: VideoJobRecord) => job.updatedAt ?? job.createdAt ?? 0;
  for (const job of jobs) {
    if (job.status !== 'succeeded' || !job.lineage) continue;
    const key = `${job.shotId}:${job.lineage}`;
    successAt.set(key, Math.max(successAt.get(key) ?? 0, timeOf(job)));
  }
  for (const entry of entries) {
    const { job } = entry;
    if (job.status !== 'failed' && job.status !== 'rejected') continue;
    const succeededAt = successAt.get(`${job.shotId}:${job.lineage}`);
    if (succeededAt !== undefined && succeededAt >= timeOf(job)) {
      entry.group = 'superseded';
      entry.superseded = true;
    }
  }
  return { entries, ready, earlierCount, unconfirmed };
}
type Receipt = ReturnType<typeof indexReceipts>['entries'][number];

function ReceiptRow({
  entry,
  t,
  zh,
  busy,
  onDownload
}: Pick<Props, 't' | 'busy' | 'onDownload'> & { entry: Receipt; zh: boolean }) {
  const { job, shot, earlier, media, superseded } = entry;
  const accepted = job.status === 'pending' || job.status === 'processing';
  const timestamp = new Date(job.createdAt).toLocaleString(zh ? 'zh-CN' : 'en');
  const context = [
    job.snippetName,
    job.taskId && `#${job.taskId}`,
    job.modelCode,
    job.duration && `${job.duration}s`
  ].filter(Boolean);
  return (
    <article className="jx-jobs-record">
      <div className="jx-jobs-id">
        <strong>{job.shotId}</strong>
        <span className="jx-jobs-status">
          {accepted && (zh ? '已受理 · ' : 'Accepted · ')}
          {t(job.status)}
        </span>
        <span className="jx-jobs-version" data-earlier={earlier}>
          {earlier && icon('earlier', 13)}
          {earlier ? t('earlier') : zh ? '当前版' : 'Current'}
        </span>
        {superseded && (
          <span className="jx-jobs-version" data-superseded="true">
            {zh ? '已被后续成功替代' : 'Superseded by later success'}
          </span>
        )}
      </div>
      <div className="jx-jobs-info">
        <div>{context.join(' · ')}</div>
        <span>{timestamp}</span>
      </div>
      {media ? (
        <div className="jx-jobs-media">
          <a href={media} target="_blank" rel="noopener noreferrer" aria-label={`${t('watch')} ${job.shotId}`}>
            {icon('watch', 14)}
            {t('watch')}
          </a>
          <button
            className="jx-btn"
            type="button"
            disabled={busy}
            aria-label={`${t('download')} ${job.shotId}`}
            onClick={() => onDownload([job.requestId])}
          >
            {icon('download', 14)}
            {t('download')}
          </button>
        </div>
      ) : (
        job.status === 'succeeded' && <span className="jx-jobs-error">{t('unavailable')}</span>
      )}
      {earlier && <History job={job} shot={shot} zh={zh} />}
      {job.videoLocalPath && (
        <div className="jx-jobs-location">
          {icon('local', 14)}
          <span>
            {t('local')} · {job.videoLocalPath}
          </span>
        </div>
      )}
      {job.tailFrameAssetName && (
        <div className="jx-jobs-location">
          {icon('tail', 14)}
          <span>
            {t('frame')} · {job.tailFrameAssetName}
          </span>
        </div>
      )}
      {[job.error, job.syncError, job.tailFrameAssetError].filter(Boolean).map((msg, i) => (
        <div key={i} className="jx-jobs-error">
          {msg}
        </div>
      ))}
    </article>
  );
}

const PAGE_SIZE = 30;
export function VideoJobs(props: Props) {
  const first = props.jobs[0];
  return <ReceiptPanel key={JSON.stringify([first?.ownerScope, first?.projectId])} {...props} />;
}

function ReceiptPanel({
  jobs,
  rows,
  busy,
  dirty,
  pollState,
  retryCount,
  onRetry,
  onSync,
  onReconcile,
  onDownload,
  outputDir,
  auto,
  setAuto,
  autoTail,
  setAutoTail,
  pollError,
  lastCheck,
  report,
  t,
  lang
}: Props) {
  const zh = lang ? lang === 'zh' : t('jobs') !== labels.jobs[1];
  const [limit, setLimit] = React.useState(PAGE_SIZE);
  const [status, setStatus] = React.useState<Group | 'all'>('all');
  const [version, setVersion] = React.useState<Version>('all');
  const [query, setQuery] = React.useState('');
  const { entries, ready, earlierCount, unconfirmed } = React.useMemo(() => indexReceipts(jobs, rows), [jobs, rows]);
  const terms = query.normalize('NFKC').toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = entries.filter(
    ({ earlier, text }) =>
      (version === 'all' || earlier === (version === 'earlier')) && terms.every((term) => text.includes(term))
  );
  const counts = { all: matches.length, unknown: 0, active: 0, failed: 0, superseded: 0, done: 0 };
  for (const entry of matches) counts[entry.group]++;
  const options = {
    all: zh ? '全部' : 'All',
    unknown: zh ? '待核对' : 'Unconfirmed',
    active: zh ? '进行中' : 'Active',
    failed: zh ? '失败 / 未受理' : 'Failed / rejected',
    superseded: zh ? '已重试成功' : 'Retried',
    done: t('succeeded')
  };
  const results = status === 'all' ? matches : matches.filter((entry) => entry.group === status);
  // Limit in receipt order before grouping, so recent results stay on the first page.
  const visible = results.slice(0, limit);
  const reset = (group: Group | 'all' = 'all') => {
    setStatus(group);
    setQuery('');
    setVersion('all');
    setLimit(PAGE_SIZE);
  };
  const search = zh ? '搜索镜头、片段、模型或任务号' : 'Search shots, snippets, models or IDs';
  const hasTail = rows.some((s) => s.references.some((r) => r.kind === 'tail_frame'));

  return (
    <section className="jx-jobs-shell" aria-label={t('jobs')}>
      <div className="jx-jobs-bar">
        <div className="jx-jobs-line">
          <strong>
            {icon('all', 21)}
            {t('jobs')} <b>{jobs.length}</b>
          </strong>
          <label>
            <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.currentTarget.checked)} />
            {t('auto')}
          </label>
          <label
            title={
              zh
                ? '成功后自动通过灵矩 CDN 截取尾帧、上传并解锁勾选下一段（仍需你确认核价与提交）'
                : 'After success, extract the tail frame via Lingju CDN, upload it and preselect the next shot (quoting and submission still need your confirmation)'
            }
          >
            <input type="checkbox" checked={autoTail} onChange={(e) => setAutoTail(e.currentTarget.checked)} />
            {zh ? '自动续接尾帧' : 'Auto tail frame'}
          </label>
          <button type="button" className="jx-btn" disabled={busy} onClick={() => onSync(false)}>
            {icon('sync')}
            {t('sync')}
          </button>
          {unconfirmed > 0 && (
            <button
              type="button"
              className="jx-btn jx-btn-primary"
              disabled={busy}
              onClick={onReconcile}
              title={
                zh
                  ? '按同名新任务与提交时间对账，不会重复提交'
                  : 'Reconcile by unique new task and submission time; never resubmits'
              }
            >
              {icon('unknown')}
              {zh ? '自动对账' : 'Reconcile'}
            </button>
          )}
        </div>
        <div className="jx-jobs-poll">
          <span role="status">
            {pollState}
            {lastCheck && ` · ${t('lastCheck')} ${lastCheck}`}
          </span>
          <span>{t('pollHint')}</span>
        </div>
      </div>
      {pollError && (
        <div className="jx-jobs-alert" role="status">
          {t('pollError')}: {pollError}
        </div>
      )}
      {unconfirmed > 0 && (
        <div className="jx-jobs-alert">
          {icon('unknown')}
          <strong>
            {t('submission_unknown')} · {unconfirmed}
          </strong>
          <button type="button" className="jx-btn" onClick={() => reset('unknown')}>
            {zh ? '查看待核对' : 'Show unconfirmed'}
          </button>
        </div>
      )}
      {report && (
        <div role="status" className={report.errors.length ? 'jx-jobs-alert' : 'jx-jobs-report'}>
          <strong>{report.summary}</strong>
          {report.errors.length > 0 && (
            <details open>
              <summary>
                {t('reportIssue')} · {report.errors.length}
              </summary>
              {report.errors.map((msg, idx) => (
                <div key={idx}>{msg}</div>
              ))}
            </details>
          )}
        </div>
      )}
      <div className="jx-jobs-tools">
        <div className="jx-jobs-downloads">
          <button className="jx-btn" type="button" disabled={busy || !ready.length} onClick={() => onDownload(ready)}>
            {icon('download')}
            {t('downloads')} ({ready.length})
          </button>
          <span>
            {t('downloadHint')} <b>{outputDir}</b>
            {results.length !== jobs.length && (zh ? '（不受下方筛选影响）' : ' (not limited by filters)')}
          </span>
        </div>
        {hasTail && (
          <div className="jx-jobs-tail">
            <button type="button" className="jx-btn" disabled={busy || dirty} onClick={() => onSync(true)}>
              {icon('tail')}
              {t('tail')}
            </button>
            <span>{t('tailHint')}</span>
          </div>
        )}
        {retryCount > 0 && (
          <div className="jx-jobs-retry">
            <button type="button" className="jx-btn" disabled={busy || dirty} onClick={onRetry}>
              {t('retry')} ({retryCount})
            </button>
            <span>
              {zh
                ? '只勾选可重试的当前版镜头，不会自动提交。'
                : 'Selects eligible current shots only. Does not submit.'}
            </span>
          </div>
        )}
      </div>
      <div className="jx-card jx-jobs-list">
        <div className="jx-jobs-filters">
          <label className="jx-jobs-search">
            {icon('search', 17)}
            <input
              className="jx-input"
              type="search"
              value={query}
              placeholder={search}
              aria-label={search}
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                setLimit(PAGE_SIZE);
              }}
            />
          </label>
          <select
            className="jx-select"
            value={version}
            aria-label={zh ? '按镜头版本筛选' : 'Filter by shot version'}
            onChange={(e) => {
              setVersion(e.currentTarget.value as Version);
              setLimit(PAGE_SIZE);
            }}
          >
            <option value="all">
              {zh ? '全部版本' : 'All versions'} ({jobs.length})
            </option>
            <option value="current">
              {zh ? '当前版本' : 'Current'} ({jobs.length - earlierCount})
            </option>
            <option value="earlier">
              {t('earlier')} ({earlierCount})
            </option>
          </select>
          <button className="jx-btn" type="button" onClick={() => reset()}>
            {zh ? '清除筛选' : 'Reset filters'}
          </button>
        </div>
        <div className="jx-jobs-groups" role="group" aria-label={zh ? '任务状态' : 'Job status'}>
          {(['all', ...sections] as const).map((key) => (
            <button
              type="button"
              key={key}
              data-group={key}
              aria-pressed={status === key}
              onClick={() => {
                setStatus(key);
                setLimit(PAGE_SIZE);
              }}
            >
              {icon(key)}
              <span>{options[key]}</span>
              <b>{counts[key]}</b>
            </button>
          ))}
        </div>
        <div className="jx-jobs-caption">
          <span role="status">
            {zh ? '显示' : 'Showing'} {visible.length} / {results.length}
          </span>
          {earlierCount > 0 && (
            <span>
              {zh
                ? '历史回执保留原记录，不代表当前版已生成。重新生成会收费。'
                : 'Earlier receipts do not count as current renders. Generating again costs points.'}
            </span>
          )}
        </div>
        {!visible.length && (
          <div className="jx-jobs-blank">
            {jobs.length ? (zh ? '没有符合筛选条件的回执。' : 'No matching receipts.') : t('emptyJobs')}
          </div>
        )}
        {sections.map((group) => {
          const items = visible.filter((entry) => entry.group === group);
          if (!items.length) return null;
          return (
            <section key={group} className="jx-jobs-section" data-group={group} aria-label={options[group]}>
              <h4>
                {icon(group)}
                {options[group]}
                <span>
                  {items.length}
                  {items.length < counts[group] && ` / ${counts[group]}`}
                </span>
              </h4>
              {items.map((entry) => (
                <ReceiptRow key={entry.job.requestId} entry={entry} t={t} zh={zh} busy={busy} onDownload={onDownload} />
              ))}
            </section>
          );
        })}
        {results.length > limit && (
          <button type="button" className="jx-btn" disabled={busy} onClick={() => setLimit((n) => n + PAGE_SIZE)}>
            {t('more')} · {results.length - limit}
          </button>
        )}
      </div>
    </section>
  );
}
