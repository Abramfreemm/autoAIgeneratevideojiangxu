# 状态机（State Machines）

本文记录匠序 Studio 里真实存在的几条状态流转，以及它们对应的代码位置。所有状态都由现有数据推导，不新增持久化字段；页面导航和自动跳转统一调用 `src/client/studio-machine.ts`。

## 1. 面板导航（`src/client/studio-machine.ts`）

面板是一个有限状态 UI：同一时间只显示一个页面，另有几个全局闸门（未保存修改、待确认报价、待确认编排预览）。任何页面切换都必须经过 `navigatePanel`，守卫集中在一处并可直接单元测试。

```mermaid
stateDiagram-v2
  [*] --> archive
  archive --> setup: 打开目录/工程
  setup --> board: 采用编排
  board --> library: 管理素材
  board --> production: 获得报价
  production --> delivery: 提交成功（≥1 段）
  production --> production: 提交失败/未受理
  setup --> library
  library --> board
  delivery --> board
  setup --> archive
  board --> archive
```

守卫顺序（`navigatePanel`）：

1. `dirty = true` 时只能进入 `board`，同时打开编辑框并提示保存/放弃；
2. 离开当前页会中止图片预览；
3. 带着报价离开当前页会清空报价并提示报价失效；
4. 目标是 `setup` 以外页面时，丢弃待确认的编排预览；
5. 面板滚回顶部。

快照到达后的落点 `pageAfterSnapshot(current, planShots, changed)`：

| 条件 | 结果页 |
| --- | --- |
| 有镜头且工作区变化 | `board` |
| 有镜头且工作区未变 | 保持当前页 |
| 无镜头且当前是 `archive`、工作区未变 | 保持 `archive` |
| 其余无镜头情况 | `setup` |

其它落点：`pageAfterPlanAdopted() = board`、`pageAfterQuote() = production`、`pageAfterSubmit(current, n) = n > 0 ? delivery : current`、`pageAfterArchiveOpen(hasPlan) = hasPlan ? board : setup`。

## 2. 工作区快照与编排生命周期

宿主端状态保存在 `workspace-state.v1.json`（见 `docs/API_CONTRACT.md`），界面状态由 `usePlanForm`、`useProductionFlow`、`useAssetUploads` 和 `StudioPanel` 共同持有。

| 状态 | 进入条件 | 说明 |
| --- | --- | --- |
| 无工程 | 尚无 `view` 快照 | 显示加载/错误重试界面 |
| 待编排（setup） | 有工程、无 `plan` | 选择剧本、模式、模板及参数 |
| 预览待确认（proposal） | 已有 `plan` 时再次编排/刷新图库 | 不覆盖原稿，返回差异对比（`PlanCompare`） |
| 已编排（board） | 已采用 `plan` | 可编辑手工稿、绑定参考图、生成白模 |
| 需复核（EDIT_NEEDS_REVIEW） | 配图/站位/原文/模板变化使旧手工稿失效 | 旧稿保留，需用户比对确认后才保存 |
| 设置已改（configChanged） | 表单参数与已保存计划不一致 | 禁止核价/上传，提示回到 setup 重新预览 |
| 报价待确认（quote） | 已核价，未提交 | 绑定 `plan.revision`，设置变更/离开页面即清空 |
| 任务进行中（pending） | 已提交，任务在 `pending`/`processing` | 生产区轮询回执，不重载计划 |
| 交付（delivery） | 已提交至少一段 | 回执同步、尾帧提取与成片下载 |

关键不变量：任何覆盖现有计划的操作都走「预览 → 用户确认（`expectedRevision` + `expectedProposal`）→ 采用并归档旧快照」；手工编辑在保存前不进入计划；核价、上传、提交只能由用户点击触发。

### 会话首页（新对话）

每次新对话（新的 `sessionId`）使用匠序插件时都从全新的首页开始，不自动载入上一次的工程：

| 阶段 | 行为 | 代码 |
| --- | --- | --- |
| 新对话进入 | 只调用宿主只读动作 `home`（连接、模板、模型、最近工程、已恢复工程），不调用 `view`，不读取任何工作区；`plan` 为 `null`、`workspaceRoot` 为空，停在 `setup` 首页 | `useWorkspaceSession.ts` 的 `loadHome`，宿主 `PlanningService.getHome` |
| 选择工程 | 点击「选择文件夹」、输入路径载入、点击最近工程或已恢复工程，才调用 `view`（带 `workspaceDir`）并进入镜头表/设置页 | `loadWorkspaceFolder` → `refresh(path)` |
| 已打开工程 | 该 `sessionId` 记入当前页面生命期内的 `startedSessions`；之后同一对话内刷新、切换页面沿用该工程（`recentRoots` 记录最近目录） | `startedSessions` / `recentRoots` |
| 再次开新对话 | 新 `sessionId` 不在 `startedSessions` 中，重新回到首页；页面刷新/重开后所有对话都从首页开始 | 挂载副作用的 `startedSessions.has(sessionId)` 判断 |


## 3. 生产任务生命周期（`src/lingju/pipeline.ts`）

`VideoJobRecord.status` 的取值与允许的流转：

```mermaid
stateDiagram-v2
  [*] --> pending: 提交成功
  [*] --> submission_unknown: 提交结果不确定
  [*] --> rejected: 平台明确拒绝（4xx 且非 408）
  pending --> processing: 平台返回排队/处理中
  pending --> pending: 平台尚未开始
  pending --> succeeded: 平台完成且有 videoUrl
  pending --> failed: 平台返回失败
  processing --> pending: 平台回到排队
  processing --> succeeded
  processing --> failed
  submission_unknown --> pending: 查到 taskId
  submission_unknown --> processing
  submission_unknown --> succeeded
  submission_unknown --> failed
  succeeded --> [*]
  failed --> [*]
  rejected --> [*]
```

- 失败/拒绝是终止状态；重试会创建新的任务记录（`retryOf` 指向原任务），不会改写旧记录。
- 同一 episode/segment 存在 `submission_unknown` 时，核价会阻止再次提交，避免重复扣费。
- `succeeded` 的任务在后续同步中只补全下载地址，不改变状态语义。

## 4. 生产队列（`src/core/production-queue.ts`）

队列可持久化状态只有 `{ ids, limit }`；行状态每次由当前计划和回执重新推导，不信任插入顺序。

| QueueRow.status | 含义 |
| --- | --- |
| `ready` | 可提交 |
| `done` | 当前版次已有成功回执 |
| `running` | 任务在 `pending`/`processing` |
| `failed` | 当前版次失败，可重试（无其它阻塞时） |
| `unknown` | 提交结果不明，需人工核对 |
| `error` | 计划问题、缺少图源等阻塞 |
| `model` | 未选择模型 |
| `previous` | 同场前段尚未成功或版本不一致 |
| `tail` | 等待或缺少有效尾帧 |
| `outside` | 队列里存在但已不在当前计划 |

`queueStep(run, report, checked, disabled, visible)` 的返回值：`wait`（等待/继续轮询）、`version`（计划版本变化）、`manual`（用户改动导致选择变化）、`complete`（队列全部完成）、`select`（选择下一批）。

## 5. 测试

- 面板状态机：`tests/unit/studio-machine.test.ts`、`tests/unit/panel-navigation.test.ts`
- 面板/生产区/设置区/镜头表/成片区组件：`tests/unit/sections.test.ts`、`production-flow.test.ts`、`setup-section.test.ts`、`board-section.test.ts`、`delivery-section.test.ts`
- 客户端 hook：`tests/unit/workspace-session.test.ts`、`plan-editing.test.ts`、`archive-browser.test.ts`、`image-preview.test.ts`、`project-binding.test.ts`、`asset-uploads.test.ts`、`plan-form.test.ts`
- 生产任务与队列：`tests/unit/production.test.ts`、`tests/unit/production-queue.test.ts`
