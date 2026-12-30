/* @jsxRuntime classic */
import * as React from 'react';
import type { LingjuProjectSummary, ProjectPlan, StudioViewSnapshot } from '../shared/types.ts';
import { formatEpisodeSelection } from '../shared/episodes.ts';
import { Glyph, ProjectShelf, type Page } from './Director.tsx';
import { PlanCompare } from './PlanCompare.tsx';
import type { Translate } from './translations.ts';
import { templatePace, templateSegmentCap } from '../core/rhythm.ts';
import type { AssetNamingReport } from '../core/asset-naming.ts';
import type { AssetUploadProgress } from '../lingju/assets.ts';
import type { RenameUploadResult } from './useAssetNaming.ts';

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
  naming: {
    namingReport: AssetNamingReport | null;
    namingResult: RenameUploadResult | null;
    namingProgress: AssetUploadProgress | null;
    previewAssetNaming: () => Promise<void>;
    applyAssetNaming: () => Promise<void>;
  };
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
  handleClearCloud: () => Promise<void>;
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
const PROJECT_PAGE_SIZE = 6;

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
    naming,
    dirty,
    episodeInput,
    folderInput,
    go,
    handleBuild,
    handlePickFolder,
    handlePickOutputDir,
    handleQueryProjects,
    handleRefresh,
    handleClearCloud,
    handleSelectProject,
    handleUseOutputDir,
    historical,
    inspect,
    loadWorkspaceFolder,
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
  const { namingReport, namingResult, namingProgress, previewAssetNaming, applyAssetNaming } = naming;
  const pace = templatePace(currentTemplate);
  const segmentCap = templateSegmentCap(currentTemplate);
  const [projectPage, setProjectPage] = React.useState(0);
  React.useEffect(() => {
    setProjectPage(0);
  }, [projects]);
  const projectPageCount = Math.max(1, Math.ceil(projects.length / PROJECT_PAGE_SIZE));
  const projectPageSafe = Math.min(projectPage, projectPageCount - 1);
  const visibleProjects = projects.slice(
    projectPageSafe * PROJECT_PAGE_SIZE,
    (projectPageSafe + 1) * PROJECT_PAGE_SIZE
  );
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
        h(
          'div',
          { className: 'jx-card-head' },
          h('h3', { className: 'jx-label' }, h(Glyph, { name: 'setup' }), t('openProject')),
          h(
            'span',
            { className: 'jx-status-pill', 'data-on': view.workspaceRoot ? 'true' : 'false' },
            view.workspaceRoot ? '已载入工程' : '未选择工程'
          )
        ),
        Boolean(view.restored?.length) &&
          Boolean(plan || !view.recent?.length) &&
          h(
            'div',
            { className: 'jx-restored-block' },
            h('div', { className: 'jx-block-title' }, t('restored')),
            h(
              'div',
              { className: 'jx-restored-list' },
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
                  h('strong', null, `#${r.projectId} · ${r.name}`),
                  h('small', null, r.path)
                )
              )
            )
          ),
        historical && h('div', { className: 'jx-warn', role: 'status' }, t('oldCatalog')),
        connected &&
          view.selectedProject &&
          h(
            'div',
            { className: 'jx-row jx-source-tools' },
            action(t('inspect'), () => runAction(inspect()), dirty),
            plan &&
              action('预览图库刷新与重排', () => runAction(handleRefresh()), dirty || (configChanged && !historical))
          ),
        audit && h('pre', { className: 'jx-pre', role: 'status' }, audit),
        h(
          'div',
          { className: 'jx-path-block' },
          h('div', { className: 'jx-block-title' }, '工程文件夹'),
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
                className: 'jx-btn jx-btn-primary',
                disabled: busy || dirty,
                onClick: () => void loadWorkspaceFolder(folderInput),
                type: 'button'
              },
              '载入'
            )
          ),
          h('div', { className: 'jx-muted jx-path-hint' }, '支持本机绝对路径；在输入框中按回车即可直接载入。')
        ),
        h(
          'div',
          { className: 'jx-workspace-status', 'data-empty': view.workspaceRoot ? 'false' : 'true' },
          h('span', { className: 'jx-status-dot', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'jx-workspace-text' },
            h('span', { className: 'jx-block-title' }, '当前工程'),
            h('strong', null, view.workspaceRoot || '尚未选择工程（上方选择文件夹、载入路径，或打开最近工程开始）'),
            view.workspaceRoot &&
              view.scripts.length === 0 &&
              h('small', { className: 'jx-warn' }, '根目录未发现 TXT / DOCX 剧本，请选择正确的剧集文件夹')
          )
        )
      ),
      // Project matching
      connected
        ? h(
            'div',
            { className: 'jx-card jx-setup-link' },
            h(
              'div',
              { className: 'jx-card-head' },
              h('h3', { className: 'jx-label' }, h(Glyph, { name: 'library' }), t('projectLink')),
              projects.length > 0 && h('span', { className: 'jx-count-pill' }, `共 ${projects.length} 个`)
            ),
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
                  className: 'jx-btn jx-btn-primary',
                  disabled: busy,
                  onClick: () => runAction(handleQueryProjects()),
                  type: 'button'
                },
                '查询项目'
              )
            ),
            projects.length > 0
              ? h(
                  React.Fragment,
                  null,
                  h(
                    'ul',
                    { className: 'jx-projects' },
                    visibleProjects.map((p) => {
                      const active = view.selectedProject?.id === p.id;
                      return h(
                        'li',
                        { key: p.id },
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'jx-project-row',
                            'data-active': active ? 'true' : 'false',
                            title: p.updatedAt ? `${p.name} · 更新 ${p.updatedAt}` : p.name,
                            disabled: busy,
                            onClick: () => runAction(handleSelectProject(p))
                          },
                          h(
                            'span',
                            { className: 'jx-project-avatar', 'aria-hidden': 'true' },
                            p.name.trim().slice(0, 1) || '项'
                          ),
                          h(
                            'span',
                            { className: 'jx-project-info' },
                            h('strong', null, p.name),
                            h(
                              'small',
                              null,
                              ` #${p.id}`,
                              p.imgCount != null ? ` · 图片 ${p.imgCount}` : '',
                              p.videoCount != null ? ` · 视频 ${p.videoCount}` : ''
                            )
                          ),
                          h(
                            'span',
                            { className: 'jx-project-flag', 'data-active': active ? 'true' : 'false' },
                            active
                              ? h(React.Fragment, null, h(Glyph, { name: 'check', size: 14 }), '已绑定')
                              : h(Glyph, { name: 'next', size: 15 })
                          )
                        )
                      );
                    })
                  ),
                  h(
                    'div',
                    { className: 'jx-project-pager' },
                    h(
                      'span',
                      { className: 'jx-muted' },
                      `第 ${projectPageSafe * PROJECT_PAGE_SIZE + 1}–${Math.min(
                        projects.length,
                        (projectPageSafe + 1) * PROJECT_PAGE_SIZE
                      )} 个 · 共 ${projects.length} 个`
                    ),
                    h(
                      'div',
                      { className: 'jx-pager-buttons' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'jx-btn jx-pager-btn',
                          'aria-label': '上一页',
                          disabled: busy || projectPageSafe === 0,
                          onClick: () => setProjectPage(projectPageSafe - 1)
                        },
                        h(Glyph, { name: 'previous', size: 14 }),
                        '上一页'
                      ),
                      h('span', { className: 'jx-pager-page' }, `${projectPageSafe + 1} / ${projectPageCount}`),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'jx-btn jx-pager-btn',
                          'aria-label': '下一页',
                          disabled: busy || projectPageSafe >= projectPageCount - 1,
                          onClick: () => setProjectPage(projectPageSafe + 1)
                        },
                        '下一页',
                        h(Glyph, { name: 'next', size: 14 })
                      )
                    )
                  )
                )
              : h(
                  'div',
                  { className: 'jx-projects-empty jx-muted' },
                  '输入项目名检索，或直接点「查询项目」读取当前账号下的手动抽项目。'
                )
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
          'div',
          { className: 'jx-rhythm-field' },
          h('span', { className: 'jx-rhythm-label' }, '时长节奏'),
          h(
            'div',
            { className: 'jx-rhythm-auto' },
            h('strong', null, '自动适配'),
            h(
              'small',
              null,
              `整段按原文估时：${pace.hint}；当前单段上限约 ${segmentCap} 秒并自动对齐模型档位；△/▲ 行按动作自然表演，其余行按台词音节，一个场景取最少合法生成组，不截半句、半次递接或未落地动作`
            )
          )
        )
      ),
      h(
        'div',
        { className: 'jx-naming-block' },
        h('div', { className: 'jx-block-title' }, '资产命名整理与上传'),
        h(
          'div',
          { className: 'jx-muted' },
          '按剧本场次规范 角色图 / 场景图 / 物品图 的文件名，再上传到当前灵矩项目。先扫描预览，确认后才改磁盘文件；原名与新名会写入「匠序/资产命名」对照 CSV，可人工恢复。名称超过平台 32 字符时会自动改用 ※ 前缀，表示由剧本自动匹配全部适用场次，不会遗漏场次。'
        ),
        h(
          'div',
          { className: 'jx-row' },
          action(
            '扫描命名方案',
            () => runAction(previewAssetNaming()),
            busy || dirty || historical || !script || !view.workspaceRoot
          )
        ),
        namingReport
          ? h(
              'div',
              null,
              h(
                'div',
                { className: 'jx-muted' },
                `共 ${namingReport.total} 张 · 待改名 ${namingReport.rename} · 已符合 ${namingReport.unchanged} · 跳过 ${namingReport.skipped} · 冲突 ${namingReport.conflicts}`
              ),
              namingReport.warnings.length
                ? h(
                    'details',
                    null,
                    h('summary', { className: 'jx-muted' }, `命名提示 ${namingReport.warnings.length} 项`),
                    h(
                      'ul',
                      null,
                      namingReport.warnings.slice(0, 50).map((warning, i) => h('li', { key: i }, warning))
                    )
                  )
                : null,
              h(
                'details',
                null,
                h(
                  'summary',
                  { className: 'jx-muted' },
                  `查看改名清单（${namingReport.items.filter((item) => item.status === 'rename').length} 条）`
                ),
                h(
                  'div',
                  { className: 'jx-pre', style: { maxHeight: '280px', overflow: 'auto' } },
                  namingReport.items
                    .filter((item) => item.status === 'rename')
                    .slice(0, 150)
                    .map((item) =>
                      h('div', { key: item.relativePath }, `${item.relativePath}  →  ${item.newRelativePath}`)
                    )
                )
              ),
              view.selectedProject
                ? h(
                    'div',
                    { className: 'jx-row' },
                    action(
                      `确认改名并上传到 #${view.selectedProject.id} ${view.selectedProject.name}`,
                      () => runAction(applyAssetNaming()),
                      busy || dirty || historical || namingReport.total === 0
                    ),
                    h(
                      'span',
                      { className: 'jx-warn' },
                      `会上传 ${namingReport.total} 张，按分类文件夹依次执行，可能需要几分钟`
                    )
                  )
                : h('div', { className: 'jx-warn' }, '请先在上方项目列表选择目标灵矩项目，再执行改名并上传。')
            )
          : null,
        namingProgress
          ? h(
              'div',
              { className: 'jx-progress-block' },
              h('div', { className: 'jx-muted' }, namingProgress.message || '准备上传…'),
              h('progress', {
                max: Math.max(1, namingProgress.itemTotal),
                value: Math.min(namingProgress.itemTotal || 1, namingProgress.itemIndex)
              }),
              h(
                'div',
                { className: 'jx-muted' },
                `文件夹 ${namingProgress.folderIndex}/${namingProgress.folderCount} · 文件 ${namingProgress.itemIndex}/${namingProgress.itemTotal} · 成功 ${namingProgress.uploaded} · 跳过 ${namingProgress.skipped} · 失败 ${namingProgress.failed}${namingProgress.active ? ' · 进行中' : ' · 已结束'}`
              )
            )
          : null,
        namingResult
          ? h(
              'div',
              null,
              h(
                'div',
                { className: 'jx-muted' },
                `命名完成：改名 ${namingResult.renamed} · 上传 ${namingResult.uploaded} · 跳过 ${namingResult.skipped} · 失败 ${namingResult.failed}`
              ),
              h('div', { className: 'jx-muted' }, `对照表：${namingResult.logPath}`),
              namingResult.uploads.length
                ? h(
                    'div',
                    { className: 'jx-muted' },
                    namingResult.uploads
                      .map((upload) => `${upload.folder}：${upload.uploaded}/${upload.total}`)
                      .join(' · ')
                  )
                : null,
              namingResult.warnings.length
                ? h(
                    'details',
                    null,
                    h('summary', { className: 'jx-muted' }, `上传提示 ${namingResult.warnings.length} 项`),
                    h(
                      'ul',
                      null,
                      namingResult.warnings.slice(0, 40).map((warning, i) => h('li', { key: i }, warning))
                    )
                  )
                : null
            )
          : null,
        plan ? h('div', { className: 'jx-warn' }, '当前已有编排：改名后请重新生成分镜与站位。') : null,
        h(
          'div',
          { className: 'jx-note jx-warn jx-clear-cloud' },
          h(
            'div',
            { className: 'jx-muted' },
            '清理云端会删除当前项目的人物、场景、物品和参考图资产，并清空面板当前工程状态；本地文件不会删除。'
          ),
          action('清理云端并重置面板', () => runAction(handleClearCloud()), busy || dirty || !view.selectedProject)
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
