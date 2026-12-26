# 匠序接口契约文档（灵矩 AI 工作台 · Host RPC · Agent Tools · TypeScript 模型）

## 1.4.0 档案与安全预排

- RPC `archive` 与工具 `jiangxu_archive` 共用服务。`action=list` 可用 `kind=current|snapshot|script`、`query`、`offset`，每页 18 条；`read` 用完整 `id`、`offset`，返回每页 5 段或原稿 40 行。返回记录的 `id` 是不透明键，不能传磁盘路径。只在当前可验证账号下枚举绑定工程。本地无绑定工程在本机可见。
- `action=save` 用 `workspaceDir` 与 `revision` 显式保存当前版；`store` 用 `workspaceDir` 和 `script` 保存根目录原文件副本。全程本机操作，存档非还原接口，不返回历史图片链接、任务令牌或账号凭据。
- `build_plan` 与 `jiangxu_plan` 可用 `previewOnly=true` 做不落盘的预排；覆盖现有计划必须携带 `expectedRevision` 与预排得到的版本（填入 `expectedProposal`），不符拒绝写入。`refresh_assets` 可用 `previewOnly`、`revision`、`expectedProposal`，迁移确认仍仅面板主动执行。查看档案、试排不提交生成。

## 1.3.0 标识与接口

插件包 `dsh-jiangxu-studio`、面板 `dsh-jiangxu-studio`、Host 行 `jiangxu-studio`、RPC `POST /api/jiangxu.studio`、工具前缀 `jiangxu_`。`view.recent` 仅在没有编排且登录时提供至多三个同归属工作区的摘要，不把其他工程的正文载入界面。下文为旧设计记录，已规范命名。

## 1.1.0 变更（其余章节为 1.0 参考设计）

- 持久化使用工程级 JSON 原子替换，不是 SQLite。核价和提交仅在面板由用户明确操作。
- `sync_report` 返回 `{jobs, extractedTails, errors}`。`pollOnly: true` 只更新进行中回执，不触发下载、提帧或上传。`sync_jobs` 保留旧数组返回。`jiangxu_sync` 支持 `offset` 分页、返回 `requestId`；`downloadVideos: true` 表示明确下载前段并上传续接尾帧。
- `download_videos` / `jiangxu_download`：提供 `requestIds` 或 `all: true`，可选 `outputDir`、`workspaceDir`。只下载成功成片，返回 `downloaded / skipped / failed / items`。Agent 单次展示前 30 条结果并标明省略数。
- `blocking_plate` / `jiangxu_plate`：`{revision, shotId, action: 'render' | 'remove', workspaceDir?}`。应用到单镜，不删除本地文件。
- `jiangxu_issue_report`：导出 Markdown/JSON 问题清单。`jiangxu_read` 支持可选 `shotIds`，每页最多 10 段，返回 `duration`、原文、前缀、正文和问题；`jiangxu_direct` 检查整批对白并一次性保存。
- `preview_local_image` 接受计划中已绑定或本地图库内的 `localPath`，校验实际字节后返回 `{dataUri}`。
- `jiangxu_queue` 按计划、当前版本回执和尾帧依赖只读预排；使用 `shotIds`、`offset` 和 `limit`，不会提交。面板队列只在本机保存段号与批量上限。
- `jiangxu_assets` 可 `inspect`、`bind`、`add`、`remove`；`inspect_assets` 仅核对；`bind_reference` 的 scope 为 shot/scene/episode/all，默认 shot。修改需携带 revision。面板的文件夹上传必须先扫描并传 expectedScanDigest。迁移后的图库重排仅在用户明确确认后解锁。

> 对应灵矩 AI 工作台网页端：`https://judian.lingjudongman.com/spa/home`  
> API 基地址：正式服 `https://judian.lingjudongman.com` / 测试服 `https://ai-video-test.judianwangluo.com`

---

## 一、灵矩 AI 工作台后端 API 契约（已对照正式服实测校验）

### 1.1 通用请求约定

| 项 | 规范 |
|---|---|
| **协议** | 强制 `HTTPS`（本地单测允许 `http://127.0.0.1`），`redirect: 'manual'` 拒绝重定向 |
| **认证头** | `Authorization: Bearer <token>`（复用宿主 DSH Credentials，不自建密码登录） |
| **来源标识头** | `X-Platform-Source: dsh-agent`（与官方 `dsh-judian-tool-plugin` 一致） |
| **字段命名** | REST 查询与请求体统一使用 `snake_case`（如 `project_id`, `per_page`, `snippet_id`, `model_code`） |
| **响应信封** | `{ code: 0 \| 200 \| "0" \| "200", message?: string, data: T }`；HTTP 401 或 `code === 401` 判定登录失效 |
| **受信任媒体 CDN 域** | `qcdn-ai.lingjudongman.com`, `qcdn.818watch.com`, `qsmcdn.919watch.com`, `qcdn-test.judianwangluo.com` |

### 1.2 核心接口清单

| 业务能力 | 方法与路径 | 关键入参 | 实测关键返回字段 |
|---|---|---|---|
| **用户信息与积分** | `GET /dshagent/user/info`（兼容回退 `/api/user/info`） | Bearer Token | `id`, `points` (安全整数), `is_primary`, `username`/`nickname` |
| **手动抽项目列表** | `GET /api/project/list` | `page`, `per_page` (≤100), `workflow=1`, `name?` | `list[].{id, name, workflow, type, style_type, project_stat}`, `total` |
| **项目详情** | `GET /api/project/info` | `id` | `id`, `name`, `workflow`, `type`, `style_type` |
| **片段列表** | `GET /api/snippet/list` | `project_id`, `page`, `per_page`, `status=0` | `list[].{id, name, remark, project_id, status}`, `total` |
| **创建片段** | `POST /api/snippet/add` | `{ project_id, name, status: 1, remark? }`（`remark` ≤60 字符） | `id`, `name`, `project_id` |
| **实时模型目录** | `GET /api/common/scene/generateConfig` | `scene=1`（视频） | 分组数组 `[{ id: 4\|5\|6, name, models: [{ model_code, name, properties: { prompt, form_config, reference_images, reference_videos, reference_audios } }] }]` |
| **项目四类资产图库** | `GET /api/character/list`<br>`GET /api/scene/list`<br>`GET /api/item/list`<br>`GET /api/reference-img/list` | `project_id`, `page`, `per_page` (≤100) | `list[].{id, project_id, name, status (1=成功), url, created_at}`, `total` |
| **七牛上传凭证** | `GET /api/common/getQiniuToken` | — | `token`, `key` (前缀), `qiniu_url`, `upload_url?` |
| **上传并登记资产到资产管理分类** | `POST /api/character/submitTask`<br>`POST /api/scene/submitTask`<br>`POST /api/item/submitTask`<br>`POST /api/reference-img/submitTask` | `{ project_id, name, img_url, scene, source, generate_method: 2 }`<br>其中 `scene/source`：人物 `2/201`、场景 `3/301`、道具 `4/401`、参考图 `59/5901` | `task_id` / `id` |
| **灵梦资产绑定查询** | `GET /api/imageAssetBind/detail`<br>`GET /api/videoAssetBind/detail` | `project_id`, `bind_type` (`1`=国内 / `2`=海外), `image_url` / `video_url` | `id`, `status` (`Active` \| `Processing` \| `Failed`) |
| **灵梦资产发起绑定** | `POST /api/imageAssetBind/update`<br>`POST /api/videoAssetBind/update` | `{ project_id, bind_type, image_url \| video_url }` | `id`, `status` |
| **批量/单条积分估算** | `POST /api/common/points/batchCalculate` | `Array<{ model_code, duration, resolution, aspect_ratio, amount, sound?, reference_images, reference_videos, reference_audios }>` | `cost_points: number[]`, `scope_cost_points: [number, number][]`, `can_submit: boolean \| 0 \| 1`, `current_points` |
| **提交融合生视频任务** | `POST /api/clip/submitTask` | `{ project_id, snippet_id, scene: 1, module_source: 103, generate_type: 6, model, name, prompt, duration, resolution, aspect_ratio, amount, sound?, reference_images, reference_videos: [], reference_audios: [] }` | `task_id` / `id` |
| **片段视频列表** | `GET /api/clip/list` | `project_id`, `snippet_id`, `type=1`, `page`, `per_page`, `name?` | `list[].{id, name, status (1=成功/3=失败), url, model_code, created_at}` |
| **单任务详情与错误** | `GET /api/task/detail`<br>`GET /api/task/errorInfo` | `project_id`, `id` | `id`, `project_id`, `name`, `status`, `url`, `post_params`, `error_message` |

### 1.3 宿主凭据复用契约（零重复登录）

`LingjuAuthBridge` 按与 `dsh-judian-tool-plugin` 完全一致的 Key 规则从 `ctx.credentials` 只读获取当前生效的灵矩身份：
- 活动服务器记录键：`credentialKey('dsh-judian-tool-plugin', 'server-selection')` → `payload.server`（`'production' | 'test'`，默认 `'production'`）。
- 正式服 Grant 键：`credentialKey('dsh-judian-tool-plugin', 'lingju-' + sha256('https://judian.lingjudongman.com').slice(0, 24))`。
- 测试服 Grant 键：`credentialKey('dsh-aigc-platform', 'lingju')`。
- 未登录或 401 失效时，向 UI 返回 `status: 'login_required'`，引导用户点击宿主顶栏/设置中的官方「登录灵矩」入口，绝不在本插件中索取或保存明文密码。

---

## 二、核心 TypeScript 领域数据模型

全部定义位于 [src/shared/types.ts](<../src/shared/types.ts>)：

- **`LingjuConnectionState`**：`{ status: 'connected' | 'login_required' | 'error'; server: 'production' | 'test'; baseUrl: string; workbenchUrl: string; accountId?: string; accountName?: string; accountKey?: string; points?: number | null; message?: string }`
- **`ProjectPlan`**：一次完整编排的不可变快照，含 `schemaVersion`, `revision`, `planKey`, `scriptName`, `sourceDigest`, `mode` (`'workbench' | 'flexible'`), `templateId`, `ownerScope`, `selectedProject`, `shots: ShotPlan[]`, `assetsCatalog: CatalogAsset[]`, `colors`, `blockingReport`, `createdAt`。
- **`ShotPlan`**：单个视频生成段，含 `id`, `episode`, `segmentNo`, `scene`, `heading`, `source`, `beats`, `estimatedSeconds`, `duration`, `modelCode`, `modelName`, `modelParams`, `references: ResolvedReference[]`, `prefix`, `direction`, `prompt`, `axisSummary`, `positions`, `voiceOnly`, `lineage`, `previousShotId?`, `previousLineage?`, `issues: ShotIssue[]`。
- **`ResolvedReference`**：有序参考图槽位，含 `slotKey`, `kind` (`'character' | 'scene' | 'item' | 'reference' | 'tail_frame' | 'blocking_plate'`), `name`, `state?`, `source` (`'cloud' | 'local' | 'tail_frame'`), `assetId?`, `url?`, `localPath?`, `digest?`, `confidence` (`'manual' | 'exact' | 'normalized' | 'memory' | 'ambiguous' | 'missing'`), `choices: string[]`, `locked: boolean`。
- **`VideoJobRecord`**：持久化到 SQLite `jobs` 表的执行状态机实体，状态枚举：
  `submission_unknown` → `preparing_references` → `pending` → `processing` → `succeeded` | `failed` | `rejected`。

---

## 三、Host-Client RPC 契约（`POST /api/jiangxu.studio`）

请求体（DSH 标准 `client-request` 信封）：
```json
{
  "type": "client-request",
  "method": "jiangxu.studio",
  "rpcId": "uuid",
  "payload": {
    "sessionId": "session-xxx",
    "action": "view | list_projects | select_project | refresh_models | build_plan | bind_reference | add_extra_reference | remove_extra_reference | update_direction | list_templates | quote_batch | submit_batch | sync_jobs | ensure_snippet | preview_local_image",
    "args": {}
  }
}
```

关键安全约束：
1. 所有变更操作（`build_plan`、`bind_reference`、`update_direction`、`quote_batch`、`submit_batch`）必须携带当前 `revision`，服务端执行乐观锁比对，防多标签并发覆写。
2. `quote_batch` 返回一次性 `quoteToken`（TTL 30 分钟，绑定 `ownerScope + planRevision + payloadFingerprint`）。
3. `submit_batch` 必须同时提供 `quoteToken` 与用户确认的 `maxBudgetPoints`（必须 `>= totalPoints`），**严禁由 Agent 工具触发**。

---

## 四、Agent Tools 契约（与 UI 共用 `StudioService`）

| 工具名 | 权限边界 | 核心参数 | 返回摘要 |
|---|---|---|---|
| `jiangxu_status` | 只读 | `workspace_dir?` | 当前灵矩连通状态、已选项目、工程剧本列表、最近编排摘要与任务统计 |
| `jiangxu_plan` | 本地写入（不扣费） | `script`, `mode?`, `template_id?`, `model_code?`, `resolution?`, `aspect_ratio?`, `max_seconds?`, `project_id?` | 编排结果 `revision`、总段数、总时长、缺图/阻塞问题摘要 |
| `jiangxu_read` | 只读 | `offset?`, `limit?`（最大 10） | 分页返回镜头原文、图序说明、站位坐标、当前 `direction` 与阻塞项 |
| `jiangxu_direct` | 本地写入（不扣费） | `revision`, `rows: [{ id, direction }]`（1–10 段） | 校验逐字台词守恒与禁止重复 `@图片` 编号后保存精修分镜，返回新 `revision` |
| `jiangxu_sync` | 只读同步 + 本地提帧 | `download_videos?` | 同步远端任务状态，若前段成功则自动提取同场尾帧并更新续段就绪状态 |
| `jiangxu_upload_assets` | 本地文件夹读取 + 灵矩资产库上传（不扣生成积分） | `folderPath`, `projectId?`, `defaultKind?`, `skipExisting?`, `dryRun?` | 按子目录或文件名前缀自动归类（人物/场景/道具/参考图）并上传登记到项目资产管理对应分类，返回成功/跳过/失败清单 |

> 资产上传接口与工作台页面 **项目详情 → 资产管理（`?projectId=...&tabGroup=asset&tab=role|scene|item|reference`）** 的对应目录一致：先经七牛上传拿到 `img_url`，再调用 `/api/{character|scene|item|reference-img}/submitTask`（`generate_method=2`）登记，随后写入项目资产列表。

> **安全红线**：`quote_batch` 与 `submit_batch` 涉及真实积分扣费，遵循 DSH 审批与 `user-actions` 规范，仅通过用户界面交互触发，不向 Agent 暴露自动扣费提交工具。
