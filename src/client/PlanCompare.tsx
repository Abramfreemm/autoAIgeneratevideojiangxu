/* @jsxRuntime classic */
import * as React from 'react';
import type { ProjectPlan } from '../shared/types.ts';
import type { Translate } from './translations.ts';
import { Glyph } from './Director.tsx';

export function PlanCompare({
  before,
  after,
  lang,
  t,
  apply,
  cancel,
  busy
}: {
  before: ProjectPlan;
  after: ProjectPlan;
  lang: 'zh' | 'en';
  t: Translate;
  apply: () => void;
  cancel: () => void;
  busy: boolean;
}) {
  const z = lang === 'zh';
  const box = React.useRef<HTMLElement>(null);
  React.useLayoutEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
    box.current?.focus({ preventScroll: true });
  }, [after]);
  const current = new Map(before.shots.map((s) => [s.id, s]));
  const changes = after.shots.flatMap((s) => {
    const prev = current.get(s.id);
    current.delete(s.id);
    if (!prev) return [{ id: s.id, reasons: [z ? '新增段' : 'New shot'] }];
    const reasons: string[] = [];
    const oldTemplateVersion = before.templateVersion ?? 3;
    const newTemplateVersion = after.templateVersion ?? 3;
    if (oldTemplateVersion !== newTemplateVersion)
      reasons.push(
        z
          ? `模板 v${oldTemplateVersion} → v${newTemplateVersion}`
          : `Template v${oldTemplateVersion} → v${newTemplateVersion}`
      );
    if (s.issues.some((i) => i.code === 'EDIT_NEEDS_REVIEW')) reasons.push(z ? '手工稿待复核' : 'Review edits');
    if (s.source !== prev.source) reasons.push(z ? '原文变化' : 'Source changed');
    if (s.duration !== prev.duration) reasons.push(`${prev.duration}s → ${s.duration}s`);
    if (JSON.stringify(s.positions) !== JSON.stringify(prev.positions))
      reasons.push(`${z ? '站位调整' : 'New blocking'}：${s.axisSummary || '—'}`);
    if (
      s.references.map((r) => `${r.slotKey}:${r.refKey}`).join('|') !==
      prev.references.map((r) => `${r.slotKey}:${r.refKey}`).join('|')
    ) {
      const old = new Map(prev.references.map((r) => [r.slotKey, r.refKey]));
      const updated = s.references
        .filter((r) => r.kind !== 'tail_frame' && old.get(r.slotKey) !== r.refKey)
        .map((r) => `${r.slotKey} → ${r.refKey ? r.label : t('unbound')}`);
      const removed = prev.references
        .filter((r) => !s.references.some((n) => n.slotKey === r.slotKey))
        .map((r) => `− ${r.slotKey}`);
      reasons.push(
        ...(updated.length || removed.length
          ? [...removed, ...updated]
          : [z ? '参考图序或尾帧变化' : 'Reference order or tail changed'])
      );
    }
    if (prev.lineage !== s.lineage && !reasons.length)
      reasons.push(z ? '提示词、模型或素材内容变化' : 'Prompt, model or media changed');
    return reasons.length ? [{ id: s.id, reasons }] : [];
  });
  for (const id of current.keys())
    changes.push({ id, reasons: [z ? '本版未包含，保留在旧快照' : 'Not in proposal; kept in snapshot'] });
  const count = after.shots.filter((s) => s.issues.some((i) => i.code === 'EDIT_NEEDS_REVIEW')).length;
  const blocked = after.shots.filter((s) => s.issues.some((i) => i.severity === 'error')).length;
  return (
    <section className="jx-card jx-compare" ref={box} tabIndex={-1} aria-label={t('comparePlan')}>
      <h3 className="jx-label">
        <Glyph name="board" />
        {t('comparePlan')}
      </h3>
      <div>
        {before.scriptName} → {after.scriptName}
      </div>
      <p>
        {z ? '素材库' : 'Assets'} {before.assetsCatalog.length} → {after.assetsCatalog.length} ·{' '}
        {before.revision.slice(0, 8)} → {after.revision.slice(0, 8)}
      </p>
      {!changes.length && before.revision !== after.revision && (
        <p className="jx-muted">
          {z
            ? '分镜内容未变，可采用最新图库和设置。'
            : 'Shot content is unchanged. You can apply the updated catalog and settings.'}
        </p>
      )}
      <div className="jx-row">
        <b>
          {before.shots.length} → {after.shots.length} {t('shotTotal')}
        </b>
        <span>
          {changes.length} {z ? '处变化' : 'changes'}
        </span>
        <span className="jx-warn">
          {z ? '阻塞' : 'Blocked'} {blocked} · {z ? '手工稿待复核' : 'Review edits'} {count}
        </span>
      </div>
      {changes.length > 0 && (
        <ul>
          {changes.map((c) => (
            <li key={c.id}>
              <b>{c.id}</b> · {c.reasons.join(' / ')}
            </li>
          ))}
        </ul>
      )}
      <p className="jx-muted">{t('planNotice')}</p>
      <div className="jx-row">
        <button type="button" className="jx-btn" onClick={cancel} disabled={busy}>
          {t('preservePlan')}
        </button>
        <button
          type="button"
          className="jx-btn jx-btn-primary"
          onClick={apply}
          disabled={busy || before.revision === after.revision}
        >
          {before.revision === after.revision ? (z ? '编排未变化' : 'Plan unchanged') : t('usePlan')}
        </button>
      </div>
    </section>
  );
}
