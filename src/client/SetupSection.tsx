/* @jsxRuntime classic */
import * as React from 'react';
import type { LingjuProjectSummary, ProjectPlan, StudioViewSnapshot } from '../shared/types.ts';
import { formatEpisodeSelection } from '../shared/episodes.ts';
import { Glyph, ProjectShelf, type Page } from './Director.tsx';
import { PlanCompare } from './PlanCompare.tsx';
import type { Translate } from './translations.ts';

export interface PlanProposal {
  before: string;
  after: ProjectPlan;
  operation: 'build_plan' | 'refresh_assets';
  request: string;
}

export interface SetupSectionProps {
  view: StudioViewSnapshot;
  plan: ProjectPlan | null;
  t: Translate;
  lang: 'zh' | 'en';
  busy: boolean;
  dirty: boolean;
  historical: boolean;
  configChanged: boolean;
  connected: boolean;
  audit: string;
  folderInput: string;
  projectQuery: string;
  projects: LingjuProjectSummary[];
  script: string;
  mode: 'workbench' | 'flexible';
  templateId: string;
  modelCode: string;
  aspectRatio: string;
  resolution: string;
  maxSeconds: number;
  episodeInput: string;
  allowMissing: boolean;
  outputDirInput: string;
  snippetStrategy: 'episode' | 'dedicated';
  currentTemplate: StudioViewSnapshot['templates'][number] | undefined;
  proposed: PlanProposal | undefined;
  section: (page: Page) => { className: string; hidden: boolean; 'aria-label': string };
  action: (text: string, fn: () => void, disabled?: boolean) => React.ReactElement;
  go: (target: Page) => void;
  runAction: (task: Promise<unknown>) => void;
  loadWorkspaceFolder: (targetPath: string) => Promise<void>;
  handlePickFolder: () => Promise<void>;
  handleBuild: (adopt?: boolean) => Promise<void>;
  handleQueryProjects: () => Promise<void>;
  handleSelectProject: (p: LingjuProjectSummary) => Promise<void>;
  handlePickOutputDir: () => Promise<unknown>;
  handleUseOutputDir: () => Promise<void>;
  inspect: () => Promise<void>;
  handleRefresh: (adopt?: boolean) => Promise<void>;
  refresh: (targetPath?: string) => Promise<unknown>;
  setScript: React.Dispatch<React.SetStateAction<string>>;
  setMode: React.Dispatch<React.SetStateAction<'workbench' | 'flexible'>>;
  setTemplateId: React.Dispatch<React.SetStateAction<string>>;
  setModelCode: React.Dispatch<React.SetStateAction<string>>;
  setAspectRatio: React.Dispatch<React.SetStateAction<string>>;
  setResolution: React.Dispatch<React.SetStateAction<string>>;
  setMaxSeconds: React.Dispatch<React.SetStateAction<number>>;
  setEpisodeInput: React.Dispatch<React.SetStateAction<string>>;
  setAllowMissing: React.Dispatch<React.SetStateAction<boolean>>;
  setOutputDirInput: React.Dispatch<React.SetStateAction<string>>;
  setFolderInput: React.Dispatch<React.SetStateAction<string>>;
  setSnippetStrategy: React.Dispatch<React.SetStateAction<'episode' | 'dedicated'>>;
  setProjectQuery: React.Dispatch<React.SetStateAction<string>>;
  setProposal: React.Dispatch<React.SetStateAction<PlanProposal | undefined>>;
}

const h = React.createElement;

/**
 * Project folder loading, project linking and plan settings. All state lives in
 * StudioPanel; this component only renders the setup page and reports events.
 */
export function SetupSection(props: SetupSectionProps) {
  const {
    action,
    allowMissing,
    aspectRatio,
    audit,
    busy,
    configChanged,
    connected,
    currentTemplate,
    dirty,
    episodeInput,
    folderInput,
    go,
    handleBuild,
    handlePickFolder,
    handlePickOutputDir,
    handleQueryProjects,
    handleRefresh,
    handleSelectProject,
    handleUseOutputDir,
    historical,
    inspect,
    loadWorkspaceFolder,
    maxSeconds,
    mode,
    modelCode,
    outputDirInput,
    plan,
    projectQuery,
    projects,
    proposed,
    refresh,
    resolution,
    runAction,
    script,
    snippetStrategy,
    templateId,
    view,
    t,
    lang,
    section,
    setAllowMissing,
    setAspectRatio,
    setEpisodeInput,
    setFolderInput,
    setMaxSeconds,
    setMode,
    setModelCode,
    setOutputDirInput,
    setProjectQuery,
    setProposal,
    setResolution,
    setScript,
    setSnippetStrategy,
    setTemplateId
  } = props;
  return h(
    'section',
    section('setup'),
    !plan &&
      h(ProjectShelf, {
        view,
        t,
        busy,
        onLoad: (path: string) => void loadWorkspaceFolder(path),
        pick: () => runAction(handlePickFolder())
      }),
    h(
      'div',
      { className: 'jx-row jx-between jx-note jx-profile' },
      connected
        ? h(
            'div',
            { className: 'jx-muted' },
            `已连接灵矩（${view.connection.server === 'test' ? '测试服' : '正式服'}）`,
            view.connection.accountName ? ` · ${view.connection.accountName}` : '',
            view.connection.points != null ? ` · 积分 ${view.connection.points}` : '',
            view.selectedProject ? ` · 项目 #${view.selectedProject.id} ${view.selectedProject.name}` : ' · 未绑定项目'
          )
        : h(
            'div',
            { className: 'jx-warn' },
            view.connection.message || '尚未登录灵矩，请在宿主侧栏登录灵矩账号',
            ' ',
            h('a', { href: view.connection.workbenchUrl, target: '_blank', rel: 'noreferrer' }, '打开灵矩工作台 ↗')
          ),
      action(t('openArchive'), () => go('archive')),
      plan && action(t('goBoard'), () => go('board'))
    ),
    // The local folder and remote project are a single setup column, independent of option height.
    h(
      'div',
      { className: 'jx-setup-stack' },
      h(
        'div',
        { className: 'jx-card jx-setup-source' },
        h('h3', { className: 'jx-label' }, h(Glyph, { name: 'setup' }), t('openProject')),
        Boolean(view.restored?.length) &&
          Boolean(plan || !view.recent?.length) &&
          h(
            'div',
            { className: 'jx-row' },
            h('span', { className: 'jx-muted' }, t('restored')),
            view.restored!.map((r) =>
              h(
                'button',
                {
                  type: 'button',
                  key: r.path,
                  title: r.path,
                  className: 'jx-btn jx-restored',
                  disabled: busy || dirty || r.path === view.workspaceRoot,
                  onClick: () => void loadWorkspaceFolder(r.path)
                },
                `#${r.projectId} · ${r.name}`
              )
            )
          ),
        historical && h('div', { className: 'jx-warn', role: 'status' }, t('oldCatalog')),
        connected &&
          view.selectedProject &&
          h(
            'div',
            { className: 'jx-row' },
            action(t('inspect'), () => runAction(inspect()), dirty),
            plan &&
              action('预览图库刷新与重排', () => runAction(handleRefresh()), dirty || (configChanged && !historical))
          ),
        audit && h('pre', { className: 'jx-pre', role: 'status' }, audit),
        h(
          'div',
          { className: 'jx-row jx-field-row jx-path-row' },
          h('input', {
            className: 'jx-input jx-grow',
            placeholder: '工程文件夹路径（可点右侧选择或手动输入后载入）',
            value: folderInput,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setFolderInput(e.target.value),
            onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter' && !busy && !dirty) void loadWorkspaceFolder(folderInput);
            }
          }),
          h(
            'button',
            { className: 'jx-btn', disabled: busy, onClick: () => runAction(handlePickFolder()), type: 'button' },
            '选择文件夹'
          ),
          h(
            'button',
            {
              className: 'jx-btn',
              disabled: busy || dirty,
              onClick: () => void loadWorkspaceFolder(folderInput),
              type: 'button'
            },
            '载入'
          )
        ),
        h(
          'div',
          { className: 'jx-muted' },
          '当前工程：',
          view.workspaceRoot || '尚未选择工程（上方选择文件夹、载入路径，或打开最近工程开始）',
          view.workspaceRoot && view.scripts.length === 0
            ? '（根目录未发现 TXT / DOCX 剧本，请选择正确的剧集文件夹）'
            : ''
        )
      ),
      // Project matching
      connected
        ? h(
            'div',
            { className: 'jx-card jx-setup-link' },
            h('h3', { className: 'jx-label' }, h(Glyph, { name: 'library' }), t('projectLink')),
            h(
              'div',
              { className: 'jx-row jx-field-row jx-query-row' },
              h('input', {
                className: 'jx-input jx-grow',
                placeholder: '按项目名检索手动抽项目',
                value: projectQuery,
                onChange: (e: React.ChangeEvent<HTMLInputElement>) => setProjectQuery(e.target.value)
              }),
              h(
                'button',
                {
                  className: 'jx-btn',
                  disabled: busy,
                  onClick: () => runAction(handleQueryProjects()),
                  type: 'button'
                },
                '查询项目'
              )
            ),
            projects.length > 0
              ? h(
                  'div',
                  { className: 'jx-row' },
                  projects.map((p) =>
                    h(
                      'button',
                      {
                        key: p.id,
                        className: 'jx-chip',
                        disabled: busy,
                        onClick: () => runAction(handleSelectProject(p)),
                        type: 'button'
                      },
                      `${p.name} #${p.id}`
                    )
                  )
                )
              : null
          )
        : null
    ),
    h(
      'div',
      { className: 'jx-card jx-setup-options' },
      h('h3', { className: 'jx-label' }, h(Glyph, { name: 'adjust' }), t('planSettings')),
      h(
        'label',
        null,
        '剧本文件 ',
        h(
          'select',
          {
            className: 'jx-select',
            value: script,
            onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setScript(e.target.value)
          },
          view.scripts.length === 0
            ? h('option', { value: '' }, '目录内没有 TXT / DOCX 剧本')
            : view.scripts.map((s) => h('option', { key: s, value: s }, s))
        )
      ),
      h(
        'div',
        { className: 'jx-row jx-field-row jx-episode-row' },
        h(
          'label',
          { className: 'jx-grow' },
          '生成集数 ',
          h('input', {
            className: 'jx-input',
            placeholder: '留空 = 全剧本全部集数；可填 1-10 或 1,3,5-8',
            value: episodeInput,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setEpisodeInput(e.target.value)
          })
        ),
        h(
          'button',
          {
            className: 'jx-btn',
            type: 'button',
            disabled: busy || !episodeInput.trim(),
            onClick: () => setEpisodeInput('')
          },
          '全部集数'
        )
      ),
      plan?.availableEpisodes?.length
        ? h(
            'div',
            { className: 'jx-muted' },
            `剧本可用集数：${formatEpisodeSelection(plan.availableEpisodes)}；当前计划：${
              plan.episodeSelection?.length ? `第 ${formatEpisodeSelection(plan.episodeSelection)} 集` : '全部集数'
            }`
          )
        : h(
            'div',
            { className: 'jx-muted' },
            '留空生成整个剧本全部集数；填写集数后只生成所选集的镜头和报价，便于按积分分批制作。'
          ),
      h(
        'label',
        { className: 'jx-row jx-warn' },
        h('input', {
          type: 'checkbox',
          checked: allowMissing,
          onChange: (e: React.ChangeEvent<HTMLInputElement>) => setAllowMissing(e.target.checked)
        }),
        '缺图/歧义镜头跳过缺失参考图继续生成（可能影响人物与场景一致性）'
      ),
      h(
        'details',
        { className: 'jx-advanced' },
        h('summary', null, t('advanced')),
        h(
          'div',
          { className: 'jx-row jx-field-row jx-path-row' },
          h(
            'label',
            { className: 'jx-grow' },
            '成片/尾帧存储文件夹 ',
            h('input', {
              className: 'jx-input',
              placeholder: '相对工程目录，可输入新文件夹，如 匠序/成片与尾帧',
              value: outputDirInput,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) => setOutputDirInput(e.target.value)
            })
          ),
          h(
            'button',
            {
              className: 'jx-btn',
              type: 'button',
              disabled: busy,
              onClick: () => runAction(handlePickOutputDir())
            },
            '选择文件夹'
          ),
          h(
            'button',
            { className: 'jx-btn', type: 'button', disabled: busy, onClick: () => runAction(handleUseOutputDir()) },
            '新建/使用'
          )
        ),
        h(
          'div',
          { className: 'jx-muted' },
          '成片和尾帧保存在该文件夹（工程目录内）；输入新路径后点“新建/使用”会自动创建。'
        ),
        h(
          'div',
          { className: 'jx-row' },
          h(
            'label',
            { className: 'jx-grow' },
            '片段组织 ',
            h(
              'select',
              {
                className: 'jx-select',
                value: snippetStrategy,
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                  setSnippetStrategy(e.target.value as 'episode' | 'dedicated')
              },
              h('option', { value: 'episode' }, '按集创建片段（第1集、第2集…）'),
              h('option', { value: 'dedicated' }, '全部放入一个专属片段（匠序自动制作）')
            )
          )
        ),
        h(
          'div',
          { className: 'jx-muted' },
          '按集创建：每集自动创建/复用片段文件夹“第N集”，片段内任务名保持场景镜头号 1-1、1-2、1-3…'
        )
      ),
      h(
        'div',
        { className: 'jx-row jx-field-row jx-mode-row' },
        h(
          'label',
          { className: 'jx-grow' },
          '模式 ',
          h(
            'select',
            {
              className: 'jx-select',
              value: mode,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setMode(e.target.value as 'workbench' | 'flexible')
            },
            h('option', { value: 'workbench' }, '项目中心自动填充（推荐）'),
            h('option', { value: 'flexible' }, '兼容模式（自选模型/精修）')
          )
        ),
        h(
          'label',
          { className: 'jx-grow' },
          '模板 ',
          h(
            'select',
            {
              className: 'jx-select',
              value: templateId,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setTemplateId(e.target.value)
            },
            view.templates.map((t) => h('option', { key: t.id, value: t.id }, `${t.name} v${t.version}`))
          )
        )
      ),
      currentTemplate
        ? h(
            'div',
            { className: 'jx-muted' },
            currentTemplate.description,
            ' ',
            h(
              'details',
              null,
              h('summary', null, '查看模板内容'),
              h('pre', { className: 'jx-pre' }, currentTemplate.body)
            )
          )
        : null,
      h(
        'div',
        { className: 'jx-row jx-field-row jx-spec-row' },
        h(
          'label',
          { className: 'jx-grow' },
          '模型 ',
          h(
            'select',
            {
              className: 'jx-select',
              value: modelCode,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setModelCode(e.target.value)
            },
            h('option', { value: '' }, '自动按实时能力选择'),
            view.models.map((m) =>
              h('option', { key: m.modelCode, value: m.modelCode }, `${m.name} (${m.maxDuration}s/${m.maxImages}图)`)
            )
          )
        ),
        h(
          'label',
          null,
          '画幅 ',
          h(
            'select',
            {
              className: 'jx-select',
              value: aspectRatio,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setAspectRatio(e.target.value)
            },
            ['9:16', '16:9', '1:1'].map((v) => h('option', { key: v, value: v }, v))
          )
        ),
        h(
          'label',
          null,
          '分辨率 ',
          h(
            'select',
            {
              className: 'jx-select',
              value: resolution,
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setResolution(e.target.value)
            },
            ['480p', '720p', '1080p'].map((v) => h('option', { key: v, value: v }, v))
          )
        ),
        h(
          'label',
          null,
          '单段上限 ',
          h('input', {
            className: 'jx-input',
            type: 'number',
            min: 4,
            max: 45,
            value: maxSeconds,
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => setMaxSeconds(Number(e.target.value) || 45)
          })
        )
      ),
      h(
        'button',
        {
          className: 'jx-btn jx-btn-primary',
          disabled: busy || dirty || historical || !script,
          onClick: () => runAction(handleBuild()),
          type: 'button'
        },
        busy ? '处理中…' : plan ? t('previewArrange') : '生成分镜与站位'
      ),
      dirty && h('div', { className: 'jx-warn' }, t('dirty')),
      proposed &&
        plan &&
        h(PlanCompare, {
          before: plan,
          after: proposed.after,
          t,
          lang,
          busy: busy || dirty,
          cancel: () => {
            setProposal(undefined);
            void refresh();
          },
          apply: () => runAction(proposed.operation === 'refresh_assets' ? handleRefresh(true) : handleBuild(true))
        })
    )
  );
}
