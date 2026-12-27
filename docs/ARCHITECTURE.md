# 匠序 · 灵矩漫剧插件 1.0 重构设计（历史方案）

> 本文是设计记录，不是已验收清单。1.1.0 以 [实际版本说明](RELEASE-1.1.0.md) 为准：存储为 JSON 原子写入，轮询与提帧分离；可选白模由 Blender 运行，常规编排仍为 TypeScript。

---

## 当前架构（1.4.x，2026-12 重构）

> 以下内容描述当前代码结构；上面的 1.0 章节保留为历史设计记录。

### 宿主端（`src/host/`）

- `service.ts`：对外门面，45 个方法全部委托给四个领域服务；RPC 与 Agent 工具共用同一实现。
- `core.ts`：共享基础设施（配置、鉴权桥、仓储、锁、进度、模板、视图读取）。
- `planning.ts` / `production.ts` / `assets.ts` / `archive-service.ts`：编排、生产、资产上传、历史存档四组领域逻辑。
- `args.ts`：RPC 与工具入参的运行时校验（类型、必填、枚举、范围、数组形状）；非法参数在进入任何文件或网络操作前返回 `INVALID_INPUT`，未知字段不会传入服务。
- `rpc.ts` / `tools.ts`：只做协议转换与调用，不再包含 `as any`。

### 客户端（`src/client/`）

- `StudioPanel.tsx`：41 行的组合根，只负责加载页判断与挂载视图。
- `useStudioPanelModel.ts`：组装全部状态 hook、计算派生值、提供跨 hook 的同步回调。
- `StudioPanelView.tsx`：纯渲染与各区组件属性装配。
- `useWorkspaceSession.ts`：视图快照、`invoke` 串行与脏状态保护、目录载入、首次加载副作用。
- `usePlanForm.ts`：编排设置表单与快照回填/切换工作区重置。
- `usePlanEditing.ts`：编排预览/采用、图库刷新、参考图绑定、手工稿保存、白模、输出目录、问题清单。
- `useProductionFlow.ts`：勾选、核价、提交、同步、下载、后台轮询。
- `useAssetUploads.ts` / `useProjectBinding.ts` / `useArchiveBrowser.ts` / `useImagePreview.ts`：资产上传、项目绑定、存档浏览、图片预览。
- `usePanelState.ts` / `usePanelNavigation.ts`：面板局部状态与导航/镜头切换/审看切换。
- `studio-machine.ts`：显式面板状态机（导航守卫与自动落点），详见 [STATE_MACHINE.md](STATE_MACHINE.md)。
- `PanelLoading.tsx` / `PanelNotices.tsx` 与各区组件（Setup/Library/Board/Production/Delivery/Archive）：渲染组件。

约束：任何页面跳转都通过 `studio-machine.ts`；任何变更类操作都通过 `invoke`（串行、脏状态保护、自动清报价）；任何覆盖计划的动作都走「预览 → 明确确认 → 刷新」。

### 测试

- `tests/unit`、`tests/contract`、`tests/integration` 由 Node 内置测试运行器执行；`npm test` 会先通过 `tests/register-tsx.mjs` 注册 esbuild 的 TSX 加载钩子，以便直接挂载 `.tsx` 组件。
- 客户端 hook 测试与组件交互测试使用 jsdom（`tests/helpers/dom.ts`），全部离线、使用合成数据，不访问真实平台或 `$DSH_HOME`。
- 文档索引：本文件（历史设计与当前结构）、[STATE_MACHINE.md](STATE_MACHINE.md)（状态机）、[API_CONTRACT.md](API_CONTRACT.md)（接口契约）。


> **目标平台**：灵矩 AI 工作台（网页端 `https://judian.lingjudongman.com/spa/home`，正式服 API `https://judian.lingjudongman.com`，测试服 API `https://ai-video-test.judianwangluo.com`）  
> **宿主环境**：DeepSeek Harness (DSH) `>=0.2.2-rc.3 <0.3.0` / Node.js `>=22.19.0`（支持 Node 24 原生 `node:sqlite`）  
> **重构定位**：彻底消除 `0.2.0` 原型中的 4.1 MB 黑盒 MCP 拼装、手搓 `iframe + innerHTML`、明文密码重登、硬编码模型/提示词与脆弱外部依赖，打造可长期维护、可测试、可平滑升级的商业正式产品。

---

## 一、从 0.2.0 Demo 到 1.0 商业版的架构演进

### 1.1 彻底消除的 8 项 Demo 缺陷与 P0 连通性断点

| 序号 | 0.2.0 原型缺陷 / P0 连通断点 | 1.0 商业正式版解决方案 |
|---|---|---|
| **P0-1** | 内嵌 4.1 MB 魔改旧版 `server.bundle.mjs` + 1.08 MB 废置 `widget.html` + 重复 `builtin-skills/`，靠子进程 MCP 转发 HTTP | **完全移除黑盒 MCP 与死代码**，构建独立模块化 `LingjuClient`（约 15 KB 纯 TypeScript），直连灵矩工作台后端 REST API |
| **P0-2** | 侧栏要求用户明文重输账号密码，走旧版 `/api/user/login` + `X-Platform-Source: web` + `x-version: 1.67.3`， token 明文存 `session.json` | **复用宿主 DSH 凭据服务**（读取 `dsh-judian-tool-plugin` 的 `server-selection` 与正式/测试服 Grant 记录），使用官方 `dshagent-v1` + `X-Platform-Source: dsh-agent`，支持正式服与测试服无缝切换 |
| **P0-3** | 线上项目资产真实命名含集场号后缀（如 `塞西莉亚 16-2、17-1`、`住院部楼下落客区-日`），原正则拆分导致匹配率极低；且 `updated_at` 在接口中不存在 | 实现 **多策略智能资产匹配引擎**（清洗尾部集场号/括号/序号、支持别名与自定义映射、显式置信度分级、`created_at`+`url` 稳定摘要） |
| **P0-4** | 融合生视频仅直传裸 `referenceImages`，不支持灵梦资产库绑定（`imageAssetBind` / `videoAssetBind`），选 `灵梦 2.5` 直接失败 | 内置 **灵梦资产绑定状态机**（自动识别 `lingmeng-mv-*` 及国内 `bind_type=1` / 海外 `bind_type=2`，自动触发绑定并轮询至 `Active`） |
| **P0-5** | 按中文显示名 `/^(happywan\|万快乐)$/i` 死锁单一模型与单一规格（480p / 9:16 / 30或45s），且硬编码单域名 `qcdn-ai.lingjudongman.com` | 按 `model_code` + 实时 `form_config` 动态适配全部融合视频模型（Happy Wan、灵梦 2.5 / Fast、灵相 W-3.0 等）；统一信任灵矩多 CDN 白名单（`qcdn-ai.lingjudongman.com`、`qcdn.818watch.com`、`qsmcdn.919watch.com`、`qcdn-test.judianwangluo.com`） |
| **P0-6** | `prefix.md` 硬编码「红果女频短剧分镜」；`panel.html` 塞入 `<iframe srcDoc>` 且用 `.remove()` 拼补丁，违反 DSH UI 规范 | 提示词升级为 **版本化模板库**（支持内置多题材模板 + 项目级自定义）；UI 重构为 **原生 React + DSH `--dsw-alias-*` 主题令牌 + `ctx.locale`**，彻底去除 `iframe` |
| **P0-7** | 剧本解析与站位预排强依赖本机 Python 3.10+ 与手写环境变量 `JIANGXU_PYTHON`；无持久化事务与并发锁 | 将 `drama-blocking` 核心纯算法（DOCX/TXT 读取、分场、声画分离、角色锁色、4 套固定场地 + A* 寻路、阵型调度）完整移植为 **纯 TypeScript 引擎**，零 Python 依赖；持久化升级为 **SQLite 事务仓储**（`node:sqlite` + JSON 原子降级） |
| **P0-8** | 零散安装脚本硬编码 `D:\lingjvAgnet`；缺乏类型检查、构建、契约测试与插件市场元数据 | 补齐 DSH 0.2.2 标准 `package.json`、`locale/*.json`、`icon.svg`、`docs/DETAIL*.md`、`Config` Schema、esbuild 构建管线与三层自动化测试套件 |

---

## 二、商业版模块化目录结构

```text
jiangxu-studio/
├── package.json                  # DSH 0.2.2 标准清单（exports/files/engines/dsh/peerDependencies）
├── cordis.patch.yml              # Cordis 插件挂载补丁
├── tsconfig.json                 # TypeScript 严格模式配置
├── icon.svg                      # 36x36 自包含插件图标
├── README.md                     # 开发、构建、测试与部署说明
├── locale/
│   ├── zh.json                   # 插件管理中文元数据（title/description/detail）
│   └── en.json                   # 插件管理英文元数据
├── docs/
│   ├── ARCHITECTURE.md           # 本文档：系统架构与演进设计
│   ├── API_CONTRACT.md           # 灵矩工作台、Host RPC 与 Agent Tools 接口契约
│   ├── DETAIL.zh.md              # 中文插件详情页
│   ├── DETAIL.md                 # 英文插件详情页
│   └── preview.svg               # 640x300 详情页功能示意矢量图
├── templates/
│   └── prompts.json              # 可配置、可版本化的多题材提示词模板库
├── scripts/
│   └── build.mjs                 # esbuild 双端构建（dist/host.js + dist/client.js）
├── src/
│   ├── shared/
│   │   ├── types.ts              # 全链路 TypeScript 领域数据模型与状态机枚举
│   │   ├── errors.ts             # 统一结构化错误码体系（JiangxuError）
│   │   ├── crypto.ts             # SHA-256 规范化指纹与确定性 ID 工具
│   │   └── media-domains.ts      # 灵矩受信任多 CDN 域名校验与文件魔数识别
│   ├── blocking/                 # 纯 TypeScript 剧本站位引擎（零 Python 依赖）
│   │   ├── docx.ts               # 零外部依赖原生 DOCX (ZIP+XML) / UTF-8 TXT 提取器
│   │   ├── parser.ts             # 分场、场头时空、人物表、动作行、对白与声源解析
│   │   ├── palette.ts            # 角色全局锁色（主角红 + HSV 共场最大色差分配）
│   │   ├── rooms.ts              # 固定场地模板（办公室/客厅/病房/餐厅+自定义）与 A* 避障寻路
│   │   ├── timeline.ts           # 进出场/姿态/落点事件展开与声画分离（VO/OS/旁白）
│   │   ├── layout.ts             # 对峙/围桌/围观/床边/会谈/车内阵型与连续段坐标继承
│   │   └── index.ts              # 站位预规划总入口（runBlockingPreplan）
│   ├── core/                     # 短剧自动化编排核心引擎
│   │   ├── templates.ts          # 提示词模板注册表、渲染与校验
│   │   ├── segmenter.ts          # 语速估时 + 动态规划（DP）智能分段（保问答对、防截断）
│   │   ├── asset-matcher.ts      # 线上+本地资产归一化、集场号清洗、模糊/显式多级匹配引擎
│   │   ├── model-resolver.ts     # 基于实时 form_config 的动态模型筛选、参数校验与计费字段构建
│   │   ├── prompt-compiler.ts    # 多模型参考图编号编译（图一 / @图片1）+ 站位与原文组装
│   │   └── planner.ts            # 完整编排流水线（剧本→站位→切段→配图→选模→提示词→质检）
│   ├── lingju/                   # 灵矩 AI 工作台真实适配层（替代 4.1 MB 黑盒 MCP）
│   │   ├── auth-bridge.ts        # 宿主 DSH Credentials 复用桥接（支持正式服/测试服/令牌脱敏）
│   │   ├── client.ts             # 灵矩 REST API 强类型客户端（分页、超时、防重定向、401 处理）
│   │   ├── uploader.ts           # 七牛云安全上传（策略校验、魔数识别、去重缓存）
│   │   ├── bindings.ts           # 灵梦多参考资产库绑定状态机（国内 bind_type=1 / 海外 2）
│   │   ├── continuity.ts         # 同场前段成片下载与 FFmpeg 尾帧智能提取（防黑帧回退）
│   │   └── pipeline.ts           # 核价（Quote）、预算校验、专属/分集片段管理、幂等提交与同步引擎
│   ├── storage/
│   │   └── repository.ts         # SQLite（node:sqlite）事务仓储（工程快照、任务状态机、尾帧缓存）
│   ├── host/
│   │   ├── config.ts             # DSH Config Schema（可配置模板、模型策略、并发、FFmpeg 路径）
│   │   ├── service.ts            # 统一业务 Service（UI 与 Agent Tools 共用单一实现）
│   │   ├── tools.ts              # DSH Agent Tools 注册（jiangxu_status/plan/read/direct/sync）
│   │   ├── rpc.ts                # DSH Client-Host RPC 路由（/api/jiangxu.studio）
│   │   └── index.ts              # Cordis Host 插件主入口
│   └── client/
│       ├── styles.ts             # 纯 --dsw-alias-* 主题令牌样式表（完整适配深浅色模式）
│       ├── StageCanvas.tsx       # 2D 俯视站位画布（支持点击选中与直观位置预览）
│       ├── StudioPanel.tsx       # 原生 React 商业版工作台面板（四阶段向导，无 iframe）
│       └── index.ts              # DSH Client 插件入口（window.__ModuleLoader__ + 右侧栏注册）
└── tests/
    ├── fixtures/                 # 脱敏的真实灵矩线上 API 响应快照（来自正式服实测）
    ├── unit/                     # 单元测试（纯算法、资产匹配、模型参数、提示词编译、SQLite）
    ├── contract/                 # 灵矩线上契约测试（验证实测 API 响应结构与字段解析）
    └── integration/              # 全链路端到端流水线集成测试（模拟真实灵矩服务器）
```

---

## 三、核心数据流与自动化流程设计

### 3.1 完整自动化状态机（吸收原 0.2.0 精华并加固）

```text
[1. 账号与工程就绪]
  宿主 DSH Credentials (dsh-judian-tool-plugin)
    ──自动读取 active server & auth_token──► LingjuAuthBridge (免密直连 formal/test)
    ──校验项目 workflow=1──► 匹配/绑定目标灵矩手动抽项目（保留 judian.lingjudongman.com/spa/home 跳转链接）

[2. 本地读本与站位预排（纯 TS，无 Python 依赖）]
  UTF-8 TXT / DOCX 剧本 + 可选 校订.json
    ──extractScriptLines──► 行号保真原文
    ──parseScenes & inspect──► 分场/时空/人物表/动作行/对白/VO声源
    ──expandTimeline & separateVisibility──► 进出场事件与声画分离
    ──lockPalette──► 角色锁色（主角 #E31525 + 高色差分配）
    ──placeRooms (A*) & arrangeLayout──► 固定坐标、朝向与移动路径

[3. 智能分段、云端/本地资产同步与配图]
  本地文件夹资产上传（外部目录自动读取）：
    扫描 人物/角色/场景/道具/参考 子目录或 人物-/场景-/道具-/参考- 文件名前缀
      ──上传至七牛──► POST /api/{character|scene|item|reference-img}/submitTask (generate_method=2)
      ──回读项目资产列表核对──► 项目资产管理各分类目录（tab=role/scene/item/reference）
  同步云端四类目录（character / scene / item / reference-img）+ 扫描本地 资产/ 目录
    ──AssetMatcher──► 多级清洗匹配（精准名 / 清洗集场号 / 时段匹配 / 造型记忆 / 换装清除）
    ──DP Segmenter──► 语速估时 + 最小切段 + 保护问答对（支持项目中心 30/45s 与灵活模式 4-45s）
    ──ModelResolver──► 按 model_code + 实时 form_config 验证时长/图数/分辨率/画幅/音频
    ──PromptCompiler──► 模板前缀 + 图序说明 + 站位坐标 + 原文/精修稿 → 生成唯一 lineage 哈希

[4. 核价、资产准备与幂等提交（防重复扣费核心链路）]
  用户勾选无阻塞段 → Quote（核算积分）
    ├─ 校验原稿 digest 与云端图库 digest 未漂移
    ├─ 本地图片去重上传至七牛（魔数校验 + 策略校验）
    ├─ POST /api/common/points/batchCalculate 获取实时积分与 can_submit
    └─ 签发 30 分钟有效、绑定 scope+fingerprint 的 QuoteToken（不落库扣费）
  用户确认预算 → Submit（提交生成）
    ├─ 若模型为灵梦系列（lingmeng-mv-*），先走 LingmengBindingManager 确保全部参考图 Active
    ├─ 按片段策略确保目标片段存在（支持“按集片段 第N集”互通模式，或“匠序专属片段”隔离模式）
    ├─ 先写入 SQLite `status='submission_unknown'` 预占位记录（强幂等 requestId）
    ├─ POST /api/clip/submitTask（自动适配 generate_type=6、module_source=103、snake_case）
    └─ 收到 taskId 更新为 `pending`；网络中断保留 `submission_unknown`，下次 sync 按唯一任务名对账

[5. 任务轮询、成片下载与同场尾帧自动续接]
  Sync 轮询 GET /api/task/detail + GET /api/clip/list
    ├─ 失败任务允许用户明确重抽（保留 retryOf 链路）
    ├─ 成功任务流式下载至工作区（校验多 CDN 白名单与 MP4/WebM 签名）
    └─ 若存在同场续段（previousLineage 匹配）：
         FFmpeg 提取尾帧（支持末帧黑屏自动前探 -0.2s/-0.5s/-1.0s）
         → 写入 SQLite `tail_frames` 缓存并带 SHA-256
         → 自动触发重排，将尾帧放入续段参考图末位，解除续段阻塞
```

### 3.2 关键架构原则

1. **单一事实源（Single Source of Truth）**：
   - `StudioService` 是唯一业务入口；DSH 侧栏 RPC（`/api/jiangxu.studio`）与 Agent Tools（`jiangxu_*`）均直接调用 `StudioService`，杜绝两套实现漂移。
   - 所有付费/写操作（`submit`）严格维持“**用户界面显式确认**”红线，Agent 工具仅可只读查询、本地预排和文本精修，不得绕过核价发起扣费。
2. **宿主安全边界与零明文凭据**：
   - 凭据永远留在 Host 内存中，仅在发起 HTTPS 请求时注入 `Authorization: Bearer <token>`；任何返回给 Client UI、Agent Tool、SQLite 持久化或错误日志的对象均经过严格脱敏，绝不泄漏 Token。
3. **版本演进与可维护性**：
   - SQLite 数据库显式记录 `schema_version`（当前 `v1`），后续版本升级通过增量 migration 脚本平滑迁移。
   - 所有灵矩接口字段解析集中于 `src/lingju/`，并通过 `tests/contract/` 的脱敏真实线上快照锁定契约，灵矩接口一旦升级只需修改适配层一处。

---

## 四、DSH 插件规范合规清单

- [x] `package.json` 声明 `dsh.bundle.patch`、`dsh.client`、`exports`（含 `./client`、`./locale/*.json`、`./icon`）、`files` 白名单、`engines.dsh`、`peerDependencies`。
- [x] `locale/zh.json` 与 `locale/en.json` 提供规范标题、能力说明与详情文档指针。
- [x] `icon.svg` 为 36×36 原创自包含 SVG（无 `<script>`/`<style>`/`<text>`/`<foreignObject>`）。
- [x] `docs/DETAIL.zh.md`、`docs/DETAIL.md` 遵循单图规范并附带 640×300 `docs/preview.svg`。
- [x] `src/client/` 直接以 React 组件挂载至 `sidebar.right.pane.tab` 插槽，使用 `--dsw-alias-*` 主题令牌，**零 `iframe`**。
- [x] Host 层通过 `ctx.effect()` 统一管理资源释放与定时清理，支持热重载（HMR）无泄漏。
