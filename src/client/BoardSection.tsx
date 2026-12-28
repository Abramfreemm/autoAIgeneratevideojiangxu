/* @jsxRuntime classic */
import * as React from 'react';
import type { IssueReportExport, ProjectPlan, ShotPlan, StudioViewSnapshot } from '../shared/types.ts';
import { EpisodeStrip, Glyph, Notes, ReferenceWall, ShotHeading, type Page } from './Director.tsx';
import { ShotBrowser } from './ShotBrowser.tsx';
import { StageCanvas } from './StageCanvas.tsx';
import { nextShotsPerScene, productionState, selectionFor } from './production.ts';
import type { Translate } from './translations.ts';

export interface BoardSectionProps {
  t: Translate;
  lang: 'zh' | 'en';
  plan: ProjectPlan;
  view: StudioViewSnapshot;
  rows: ShotPlan[];
  activeIdx: number;
  activeShot: ShotPlan | undefined;
  review: boolean;
  busy: boolean;
  dirty: boolean;
  historical: boolean;
  configChanged: boolean;
  locked: boolean;
  state: ReturnType<typeof productionState>;
  checked: Set<string>;
  scope: 'shot' | 'scene' | 'episode' | 'all';
  setScope: React.Dispatch<React.SetStateAction<'shot' | 'scene' | 'episode' | 'all'>>;
  editOpen: boolean;
  setEditOpen: React.Dispatch<React.SetStateAction<boolean>>;
  issuesOpen: boolean;
  setIssuesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  resetEdit: number;
  setResetEdit: React.Dispatch<React.SetStateAction<number>>;
  draftText: string;
  error: string;
  hasPlate: boolean | undefined;
  issueReport: IssueReportExport | null;
  editorRef: React.RefObject<HTMLDivElement>;
  directionEl: React.RefObject<HTMLTextAreaElement>;
  prefixEl: React.RefObject<HTMLTextAreaElement>;
  sourceEl: React.RefObject<HTMLTextAreaElement>;
  action: (text: string, fn: () => void, disabled?: boolean) => React.ReactElement;
  runAction: (task: Promise<unknown>) => void;
  go: (target: Page) => void;
  chooseShot: (index: number) => boolean;
  changeSelection: (next: Set<string>) => void;
  markDirty: () => void;
  refresh: (targetPath?: string) => Promise<unknown>;
  handleBindRef: (slot: string, refKey: string) => Promise<unknown>;
  handleExportIssueReport: () => Promise<unknown>;
  handlePlate: (action: 'render' | 'remove') => Promise<unknown>;
  handleSaveDirection: () => Promise<unknown>;
  prepareDraft: (all: boolean) => void;
  showImage: (ref: { localPath?: string; url?: string; label: string; slotKey?: string }) => Promise<void>;
  setDirty: React.Dispatch<React.SetStateAction<boolean>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  section: (page: Page) => { className: string; hidden: boolean; 'aria-label': string };
}

const h = React.createElement;

/**
 * Shot desk: index, monitor, script/notes, reference wall, edit box and the
 * director review mode. Editing remains local until the explicit save button.
 */
export function BoardSection(props: BoardSectionProps) {
  const {
    t,
    lang,
    plan,
    view,
    rows,
    activeIdx,
    activeShot,
    review,
    busy,
    dirty,
    historical,
    configChanged,
    locked,
    state,
    checked,
    scope,
    setScope,
    editOpen,
    setEditOpen,
    issuesOpen,
    setIssuesOpen,
    resetEdit,
    setResetEdit,
    draftText,
    error,
    hasPlate,
    issueReport,
    editorRef,
    directionEl,
    prefixEl,
    sourceEl,
    action,
    runAction,
    go,
    chooseShot,
    changeSelection,
    markDirty,
    refresh,
    handleBindRef,
    handleExportIssueReport,
    handlePlate,
    handleSaveDirection,
    prepareDraft,
    showImage,
    setDirty,
    setError,
    section
  } = props;
  const perScene = nextShotsPerScene(rows, state.eligible);
  return h(
    'section',
    section('board'),
    h(
      'article',
      { className: 'jx-desk' },
      activeShot &&
        h(
          'div',
          { className: 'jx-slate-wrap', ref: editorRef },
          h(ShotHeading, {
            shot: activeShot,
            t,
            dirty,
            review,
            disabled: busy || dirty,
            first: activeIdx === 0,
            last: activeIdx === rows.length - 1,
            status: state.statusOf(activeShot),
            prev: () => chooseShot(activeIdx - 1),
            next: () => chooseShot(activeIdx + 1)
          })
        ),
      h(
        'div',
        { className: 'jx-booth' },
        h(ShotBrowser, {
          key: plan.workspaceRoot + plan.scriptName,
          catalog: plan.assetsCatalog,
          rows,
          activeIdx,
          checked,
          jobs: view.jobs,
          onPick: chooseShot,
          onOpen: showImage,
          disabled: busy,
          lang
        }),
        activeShot &&
          h(
            React.Fragment,
            null,
            h(ReferenceWall, {
              key: JSON.stringify([activeShot.id, plan.revision]),
              shot: activeShot,
              catalog: plan.assetsCatalog,
              open: showImage,
              bind: (slot: string, ref: string) => runAction(handleBindRef(slot, ref)),
              disabled: locked,
              review,
              t,
              tools: h(
                'div',
                { className: 'jx-row jx-tools' },
                h(
                  'label',
                  { className: 'jx-row' },
                  t('sourceScope'),
                  h(
                    'select',
                    {
                      className: 'jx-select',
                      style: { width: 'auto' },
                      value: scope,
                      disabled: busy || dirty,
                      onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setScope(e.target.value as typeof scope)
                    },
                    h('option', { value: 'shot' }, t('justShot')),
                    h('option', { value: 'scene' }, t('byScene')),
                    h('option', { value: 'episode' }, t('byEpisode')),
                    h('option', { value: 'all' }, t('allNamed'))
                  )
                ),
                action(t('manage'), () => go('library'), dirty)
              )
            }),
            h(Notes, {
              key: review ? 'review' : 'work',
              shot: activeShot,
              t,
              review,
              stage: h(
                'div',
                { className: 'jx-plot' },
                h(StageCanvas, { positions: activeShot.positions, colors: plan.colors, lang }),
                !review &&
                  h(
                    'details',
                    { className: 'jx-plate' },
                    h('summary', null, t('mannequin')),
                    h(
                      'div',
                      { className: 'jx-row' },
                      action(
                        t(hasPlate ? 'renderAgain' : 'plate'),
                        () => runAction(handlePlate('render')),
                        dirty || historical || !Object.keys(activeShot.positions).length || configChanged
                      ),
                      hasPlate &&
                        action(
                          t('removePlate'),
                          () => runAction(handlePlate('remove')),
                          dirty || historical || configChanged
                        ),
                      h('span', { className: 'jx-muted' }, t('plateHint'))
                    )
                  )
              )
            })
          )
      ),
      activeShot &&
        h(
          React.Fragment,
          null,
          h(EpisodeStrip, {
            rows,
            activeIdx,
            choose: chooseShot,
            t,
            disabled: busy || dirty,
            success: state.succeeded
          }),
          activeShot.issues.length > 0 &&
            !review &&
            h(
              'details',
              { className: 'jx-note jx-warn' },
              h(
                'summary',
                null,
                `${t('check')} · ${activeShot.issues.length}    ${activeShot.issues[0]?.slotKey ?? ''}`
              ),
              activeShot.issues.map((issue, i) => h('p', { key: i }, issue.message))
            ),
          h(
            'details',
            {
              className: 'jx-card jx-edit',
              hidden: review,
              open: editOpen,
              onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => setEditOpen(e.currentTarget.open)
            },
            h(
              'summary',
              null,
              h(Glyph, { name: 'script' }),
              t('editText'),
              dirty && h('span', { className: 'jx-warn' }, t('autoSaveOff'))
            ),
            activeShot.issues.some((i) => i.code === 'EDIT_NEEDS_REVIEW') &&
              view.options.edits?.[activeShot.id] &&
              h(
                'section',
                { className: 'jx-note jx-warn' },
                h('strong', null, '旧手工稿仅供比对，未自动套用。请核对下方新稿、图序、人物和时长。'),
                h('pre', { className: 'jx-pre' }, view.options.edits[activeShot.id]!.direction),
                h(
                  'div',
                  { className: 'jx-row' },
                  action(
                    '将旧正文放入编辑框',
                    () => {
                      if (directionEl.current) {
                        directionEl.current.value = view.options.edits![activeShot.id]!.direction;
                        markDirty();
                      }
                    },
                    historical || dirty
                  ),
                  action(
                    '确认使用下方新稿',
                    () => {
                      if (window.confirm('确认采纳下方新版正文，并将上一版手工稿保留在历史快照中？'))
                        runAction(handleSaveDirection());
                    },
                    historical || dirty
                  )
                )
              ),
            h(
              'div',
              { className: 'jx-row' },
              action(t('ai'), () => prepareDraft(false), historical || dirty || !activeShot),
              action(t('aiAll'), () => prepareDraft(true), historical || dirty || !rows.length),
              action(t('readSaved'), () => void refresh(), dirty)
            ),
            draftText &&
              h(
                'details',
                { open: Boolean(error) },
                h('summary', null, t('draft')),
                h('textarea', {
                  className: 'jx-textarea',
                  readOnly: true,
                  value: draftText,
                  rows: 6,
                  'aria-label': t('draft'),
                  onFocus: (e: React.FocusEvent<HTMLTextAreaElement>) => e.target.select()
                })
              ),
            h(
              'details',
              { className: 'jx-advanced' },
              h('summary', { className: 'jx-muted' }, '原文与提示词前缀（可编辑并保存）'),
              h('label', { className: 'jx-muted' }, '原文（剧本片段，可编辑）'),
              h('textarea', {
                ref: sourceEl,
                disabled: busy || historical,
                onChange: markDirty,
                'aria-label': '原文',
                className: 'jx-textarea',
                rows: 5,
                defaultValue: activeShot.source,
                key: `${resetEdit}-${plan.revision}-${activeShot.id}-source`
              }),
              h('label', { className: 'jx-muted' }, '提示词前缀（模板/参考图/站位，可编辑）'),
              h('textarea', {
                ref: prefixEl,
                disabled: busy || historical,
                onChange: markDirty,
                'aria-label': '提示词前缀',
                className: 'jx-textarea',
                rows: 10,
                defaultValue: activeShot.prefix,
                key: `${resetEdit}-${plan.revision}-${activeShot.id}-prefix`
              })
            ),
            h('label', { className: 'jx-muted' }, '分镜正文（可编辑）'),
            h('textarea', {
              ref: directionEl,
              disabled: busy || historical,
              onChange: markDirty,
              'aria-label': '分镜正文',
              className: 'jx-textarea',
              rows: 8,
              defaultValue: activeShot.direction,
              key: `${resetEdit}-${plan.revision}-${activeShot.id}-direction`
            }),
            h(
              'div',
              { className: 'jx-row' },
              h(
                'button',
                {
                  className: 'jx-btn jx-btn-primary',
                  disabled: busy || historical || !dirty,
                  onClick: () => runAction(handleSaveDirection()),
                  type: 'button'
                },
                t('editSaved')
              ),
              dirty &&
                action(t('discard'), () => {
                  setDirty(false);
                  setError('');
                  setResetEdit((v) => v + 1);
                }),
              h(
                'span',
                { className: dirty ? 'jx-warn' : 'jx-muted' },
                dirty ? t('dirty') : '保存后重新核价，生成时会使用修改后的提示词'
              )
            )
          ),
          !review &&
            h(
              'div',
              { className: 'jx-row jx-dock' },
              h(
                'label',
                { className: 'jx-row' },
                h('input', {
                  type: 'checkbox',
                  checked: checked.has(activeShot.id),
                  disabled: busy || dirty || historical || !state.eligible.has(activeShot.id),
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                    const next = new Set(checked);
                    if (e.target.checked) next.add(activeShot.id);
                    else next.delete(activeShot.id);
                    changeSelection(next);
                  }
                }),
                h('strong', null, activeShot.id)
              ),
              h('span', { className: 'jx-grow jx-muted' }, `${t('marked')} ${checked.size} / ${rows.length}`),
              action(
                `全选可生成 (${state.available.length})`,
                () => changeSelection(selectionFor(state.available, 'all')),
                busy || dirty || historical || !state.available.length
              ),
              action(
                `勾选各场下一段 (${perScene.length})`,
                () => changeSelection(new Set(perScene)),
                busy || dirty || historical || !perScene.length
              ),
              action('清空已选', () => changeSelection(new Set()), busy || dirty || historical || !checked.size),
              action(t('production') + ' →', () => go('production'), dirty)
            )
        )
    ),
    !review &&
      h(
        'details',
        {
          className: 'jx-card jx-reports',
          open: issuesOpen,
          onToggle: (e: React.SyntheticEvent<HTMLDetailsElement>) => setIssuesOpen(e.currentTarget.open)
        },
        h('summary', null, h(Glyph, { name: 'check' }), t('viewIssues')),
        h(
          'button',
          {
            className: 'jx-btn',
            disabled: busy,
            onClick: () => runAction(handleExportIssueReport()),
            type: 'button'
          },
          '导出问题清单'
        ),
        issueReport ? h('div', { className: 'jx-muted' }, `问题清单文件：${issueReport.relativeMarkdownPath}`) : null,
        h(
          'details',
          null,
          h('summary', { className: 'jx-muted' }, '读本复核（解析提示与站位术语说明；真正阻塞见问题镜头清单）'),
          h('pre', { className: 'jx-pre' }, plan.blockingReport)
        ),
        rows.some((r) => r.issues.length > 0)
          ? h(
              'details',
              null,
              h(
                'summary',
                { className: 'jx-muted jx-blue-text' },
                `问题镜头清单（${rows.filter((r) => r.issues.length > 0).length} 段）`
              ),
              issuesOpen &&
                rows.map((s, i) =>
                  s.issues.length > 0
                    ? h(
                        'div',
                        { key: s.id, className: 'jx-row' },
                        h(
                          'button',
                          {
                            className: 'jx-chip jx-chip-blue',
                            type: 'button',
                            onClick: () => chooseShot(i)
                          },
                          s.id
                        ),
                        h('span', { className: 'jx-muted' }, s.issues.map((issue) => issue.message).join(' / '))
                      )
                    : null
                )
            )
          : null
      )
  );
}
