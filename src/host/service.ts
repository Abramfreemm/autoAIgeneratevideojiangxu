import { readFile, readdir, mkdir, appendFile, writeFile, mkdtemp, rm, stat, lstat } from 'node:fs/promises';
import { detectMediaFormat } from '../shared/media-domains.ts';
import { downloadFinishedVideos, type DownloadReport } from '../lingju/downloads.ts';
import { renderBlockingPlate } from '../blocking/plate.ts';
import { applyDirectionEdits } from '../core/direction-edits.ts';
import { scanLocalAssets } from '../core/asset-matcher.ts';
import { planQueue } from '../core/production-queue.ts';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  AssetKind,
  BatchQuote,
  CatalogAsset,
  LingjuConnectionState,
  LingjuProjectSummary,
  LingjuServerId,
  PlanOptions,
  ProjectPlan,
  PromptTemplate,
  ShotPlan,
  StudioViewSnapshot,
  VideoJobRecord,
  VideoModelSpec
} from '../shared/types.ts';
import { assertCondition, JiangxuError } from '../shared/errors.ts';
import { sha256Hex } from '../shared/crypto.ts';
import {planRevision} from '../core/plan-revision.ts';
import { LingjuAuthBridge, type CredentialsServiceLike } from '../lingju/auth-bridge.ts';
import { LingjuClient } from '../lingju/client.ts';
import { LingjuUploader } from '../lingju/uploader.ts';
import { LingmengBindingManager } from '../lingju/bindings.ts';
import {
  createBatchQuote,
  ensureDedicatedSnippet,
  submitBatchQuote,
  syncOwnerJobs,
  type SyncBatchResult
} from '../lingju/pipeline.ts';
import { StudioRepository } from '../storage/repository.ts';
import { queryShelf, singleEntry, SCRIPT_MAX } from '../storage/archive.ts';
import type { ShelfQuery, ShelfPage } from '../shared/archive.ts';
import { scanDigest, scanAssetFolder, uploadAssetFolderToLingju, uploadSingleAssetToLingju } from '../lingju/assets.ts';
import { parseEpisodeSelection } from '../shared/episodes.ts';
import {
  assertPathInsideWorkspace,
  buildProjectPlan,
  listWorkspaceScripts
} from '../core/planner.ts';
import { PromptTemplateRegistry } from '../core/templates.ts';
import { buildIssueReport } from '../core/issue-report.ts';
import type { JiangxuConfig } from './config.ts';
import { DEFAULT_CONFIG, resolveConfig } from './config.ts';

export interface ServiceContext {
  dataDir: string;
  credentials?: CredentialsServiceLike;
  config?: Partial<JiangxuConfig>;
  fetchImpl?: typeof fetch;
  getWorkspaceDir: (sessionId: string) => Promise<string> | string;
  pickFolder?: (signal?: AbortSignal) => Promise<string | null>;
}

interface QuoteCacheEntry {
  batch: BatchQuote;
  accountId?: string;
  workspaceRoot: string;
}

export class StudioService {
  private readonly cfg: JiangxuConfig & typeof DEFAULT_CONFIG;
  private readonly authBridge: LingjuAuthBridge;
  private readonly repositories = new Map<string, StudioRepository>();
  private readonly quotesBySession = new Map<string, QuoteCacheEntry>();
  private readonly locks = new Set<string>();
  private readonly progressByKey = new Map<string, string>();
  private readonly modelCache = new Map<string, { at: number; models: VideoModelSpec[] }>();
  private readonly userInfoCache = new Map<string, { at: number; id: number; points: number | null; nickname?: string }>();
  private templatesPromise: Promise<PromptTemplateRegistry> | null = null;
  private readonly dataDir: string;
  private readonly getWorkspaceDir: (sessionId: string) => Promise<string> | string;
  private readonly fetchImpl?: typeof fetch;
  private readonly pickFolderImpl?: (signal?: AbortSignal) => Promise<string | null>;

  constructor(ctx: ServiceContext) {
    this.cfg = resolveConfig(ctx.config);
    this.authBridge = new LingjuAuthBridge(ctx.credentials);
    this.dataDir = ctx.dataDir;
    this.getWorkspaceDir = ctx.getWorkspaceDir;
    this.fetchImpl = ctx.fetchImpl;
    this.pickFolderImpl = ctx.pickFolder;
  }

  async pickFolder(_sessionId: string, signal?: AbortSignal): Promise<{ path: string | null }> {
    if (!this.pickFolderImpl) return { path: null };
    const path = await this.pickFolderImpl(signal);
    return { path: path ?? null };
  }

  private async repositoryFor(workspaceRoot: string): Promise<StudioRepository> {
    const key = process.platform === 'win32' ? workspaceRoot.toLowerCase() : workspaceRoot;
    let repo = this.repositories.get(key);
    if (!repo) {
      const dir = join(this.dataDir, 'workspaces', sha256Hex(key).slice(0, 24));
      await mkdir(dir, { recursive: true });
      repo = new StudioRepository(dir);
      await repo.ensureLoaded();
      this.repositories.set(key, repo);
    }
    return repo;
  }

  private async ownedState(repo:StudioRepository,root:string) {
    const state=await repo.readWorkspaceState();
    const plan=state.plan;
    if(!plan)return state;
    const sameRoot=process.platform==='win32'?plan.workspaceRoot.toLowerCase()===root.toLowerCase():plan.workspaceRoot===root;
    assertCondition(sameRoot,'WORKSPACE_ACCESS_DENIED','记录的工程目录与当前目录不一致');
    if(plan.selectedProject) {
      const connection=await this.authBridge.connectionState();
      assertCondition(connection.status==='connected' && plan.ownerScope===this.ownerScopeFor(connection,plan.selectedProject.id) &&
        (!state.selectedProject||state.selectedProject.id===plan.selectedProject.id),'SCOPE_CHANGED','当前账号与原工程不一致，请登录原账号或选择其他目录');
    } else assertCondition(plan.ownerScope==='local','SCOPE_CHANGED','未能验证工程归属');
    return state;
  }

  async templates(): Promise<PromptTemplateRegistry> {
    if (!this.templatesPromise) {
      const custom: PromptTemplate[] = [];
      if (this.cfg.templatesFile) {
        try {
          const raw = await readFile(this.cfg.templatesFile, 'utf8');
          const arr = JSON.parse(raw) as PromptTemplate[];
          if (Array.isArray(arr)) custom.push(...arr);
        } catch {
          // Ignore missing optional custom templates file
        }
      }
      this.templatesPromise = PromptTemplateRegistry.loadDefault(custom);
    }
    return this.templatesPromise;
  }

  private async buildClient(opts: { requireAuth?: boolean; preferredServer?: LingjuServerId; signal?: AbortSignal } = {}): Promise<{
    connection: LingjuConnectionState;
    client?: LingjuClient;
    ownerScope: string;
    server: LingjuServerId;
  }> {
    const session = await this.authBridge.resolveSession(opts.preferredServer);
    const state: LingjuConnectionState = { status: session.connected ? 'connected' : 'login_required',
      server: session.server, baseUrl: session.baseUrl, workbenchUrl: session.workbenchUrl,
      accountKey: session.accountKey, accountId: session.accountId, accountName: session.accountName,
      points: null, message: session.message };
    if (session.connected && session.token) {
      try {
        const client = new LingjuClient({
          baseUrl: session.baseUrl,
          token: session.token,
          signal: opts.signal,
          fetchImpl: this.fetchImpl,
          extraAllowedMediaHosts: this.cfg.extraMediaHosts ?? []
        });
        const infoCacheKey = `${session.baseUrl}|${session.accountKey ?? session.accountName ?? ''}|${session.accountId ?? ''}`;
        let info = this.userInfoCache.get(infoCacheKey);
        if (opts.requireAuth || !info || Date.now() - info.at > 5000) {
          const fresh = await client.userInfo();
          info = { at: Date.now(), id: fresh.id, points: fresh.points, nickname: fresh.nickname };
          this.userInfoCache.set(infoCacheKey, info);
        }
        state.points = info.points;
        if (Number.isSafeInteger(info.id) && info.id > 0) state.accountId = String(info.id);
        if (!state.accountName && info.nickname) state.accountName = info.nickname;
        const ownerScope = sha256Hex([
          session.accountKey ?? session.accountName ?? 'anon',
          session.server,
          session.baseUrl
        ]).slice(0, 24);
        return { connection: state, client, ownerScope, server: session.server };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          connection: { ...state, status: msg.includes('登录') ? 'login_required' : 'error', message: msg },
          client: undefined,
          ownerScope: 'anonymous',
          server: session.server
        };
      }
    }
    return { connection: state, client: undefined, ownerScope: 'anonymous', server: session.server };
  }

  private ownerScopeFor(connection: LingjuConnectionState, projectId: number): string {
    return sha256Hex([
      connection.accountKey ?? connection.accountName ?? 'anon',
      connection.server,
      projectId
    ]).slice(0, 24);
  }

  private async getModelPool(
    client: LingjuClient,
    connection: LingjuConnectionState,
    force = false
  ): Promise<VideoModelSpec[]> {
    const key = `${connection.server}|${connection.accountKey ?? connection.accountName ?? ''}`;
    const cached = this.modelCache.get(key);
    if (!force && cached && Date.now() - cached.at < 60_000) return cached.models;
    const models = await client.listVideoModels();
    this.modelCache.set(key, { at: Date.now(), models });
    return models;
  }

  private async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    key = process.platform === 'win32' ? resolve(key).toLowerCase() : resolve(key);
    if (this.locks.has(key)) {
      throw new JiangxuError('LOCK_BUSY', '当前工程正在执行操作，请稍候重试');
    }
    this.locks.add(key);
    try {
      return await fn();
    } finally {
      this.locks.delete(key);
    }
  }

  progress(workspaceRoot: string): string {
    const key = process.platform === 'win32' ? workspaceRoot.toLowerCase() : workspaceRoot;
    return this.progressByKey.get(key) ?? '';
  }

  async recordError(action: string, error: unknown): Promise<void> {
    try {
      await mkdir(this.dataDir, { recursive: true });
      const code = error instanceof JiangxuError ? `${error.code}: ` : '';
      const detail = error instanceof Error ? error.stack ?? error.message : String(error);
      await appendFile(
        join(this.dataDir, 'errors.log'),
        `${new Date().toISOString()} [${action}] ${code}${detail}\n`,
        'utf8'
      );
    } catch {
      // Diagnostics must never mask the RPC error response.
    }
  }

  private say(workspaceRoot: string, text: string): void {
    const key = process.platform === 'win32' ? workspaceRoot.toLowerCase() : workspaceRoot;
    this.progressByKey.set(key, text);
  }

  private async recoveredWorkspaces(connection: LingjuConnectionState) {
    if (connection.status !== 'connected') return [];
    try {
      const index = JSON.parse(await readFile(join(this.dataDir, 'recovered.v1.json'), 'utf8'));
      if (index.version !== 1 || !Array.isArray(index.items)) return [];
      return index.items.filter((r: any) => r && typeof r.path === 'string' && isAbsolute(r.path) &&
        Number.isSafeInteger(r.projectId) && typeof r.name === 'string' && r.ownerScope === this.ownerScopeFor(connection, r.projectId))
        .map(({ path, projectId, name, restoredRevision }: any) => ({ path, projectId, name, restoredRevision })) as NonNullable<StudioViewSnapshot['restored']>;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw new JiangxuError('INVALID_INPUT', '恢复目录索引读取失败，请核对备份后重试');
    }
  }

  private async pendingRestore(root: string, plan: ProjectPlan, options: Partial<PlanOptions>, connection: LingjuConnectionState) {
    const entry = (await this.recoveredWorkspaces(connection)).find(r => resolve(r.path).toLowerCase() === resolve(root).toLowerCase() && r.projectId === plan.selectedProject?.id);
    const review = options.catalogReview;
    return entry && !(review && review.ownerScope === plan.ownerScope && review.scriptDigest === plan.sourceDigest && review.originalRevision === entry.restoredRevision) ? entry : undefined;
  }

  // Local shortcuts for the empty landing page. Read only owned plan summaries, never scan business folders.
  private async recentProjects(connection: LingjuConnectionState): Promise<NonNullable<StudioViewSnapshot['recent']>> {
    if (connection.status !== 'connected') return [];
    const dir=join(this.dataDir,'workspaces');
    const list=await readdir(dir,{withFileTypes:true}).catch(()=>[]);
    const hits=[];
    for (const entry of list.filter(e=>e.isDirectory() && /^[a-f0-9]{24}$/.test(e.name)).slice(0,48)) {
      try {
        const file=join(dir,entry.name,'workspace-state.v1.json');
        const info=await lstat(file);
        if(info.isFile() && info.size<=32*1024*1024) hits.push({file,mtime:info.mtimeMs,key:entry.name});
      } catch { /* A removed project is not a failed landing page. */ }
    }
    const result:NonNullable<StudioViewSnapshot['recent']>=[];
    for (const hit of hits.sort((a,b)=>b.mtime-a.mtime).slice(0,10)) {
      try {
        const {plan}=JSON.parse(await readFile(hit.file,'utf8')) as {plan: ProjectPlan|null};
        if(!plan?.selectedProject || !plan.shots?.length || typeof plan.scriptName!=='string' || !isAbsolute(plan.workspaceRoot)) continue;
        const projectId=plan.selectedProject.id;
        if(plan.ownerScope!==this.ownerScopeFor(connection,projectId) || !Number.isSafeInteger(projectId)) continue;
        if(sha256Hex(process.platform==='win32'?plan.workspaceRoot.toLowerCase():plan.workspaceRoot).slice(0,24)!==hit.key) continue;
        result.push({path:plan.workspaceRoot,script:plan.scriptName,shots:plan.shots.length,projectId});
        if(result.length>=3) break;
      } catch { /* Ignore incomplete or incompatible states. */ }
    }
    return result;
  }

  async getView(sessionId: string, workspaceDirOverride?: string): Promise<StudioViewSnapshot> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, workspaceDirOverride);
    const repo = await this.repositoryFor(workspaceRoot);
    const stored = await this.ownedState(repo,workspaceRoot);
    const { connection, client, ownerScope } = await this.buildClient({});

    let models: VideoModelSpec[] = [];
    let selectedProject: LingjuProjectSummary | undefined =
      stored.selectedProject ?? stored.plan?.selectedProject;
    let dedicatedSnippetName: string | undefined;

    if (client && connection.status === 'connected') {
      try {
        models = await this.getModelPool(client, connection);
      } catch {
        models = [];
      }
      if (selectedProject) {
        const scope = this.ownerScopeFor(connection, selectedProject.id);
        if (stored.plan?.ownerScope === scope) {
          dedicatedSnippetName = `匠序自动制作-${scope.slice(0, 12)}`;
        }
      }
    }

    const scripts = await listWorkspaceScripts(workspaceRoot).catch(() => []);
    const registry = await this.templates();
    const jobs = selectedProject
      ? repo.listJobsByOwner(this.ownerScopeFor(connection, selectedProject.id))
      : repo.listJobsByOwner(ownerScope);

    const plan = stored.plan;
    if(plan?.selectedProject) assertCondition(plan.ownerScope===this.ownerScopeFor(connection,plan.selectedProject.id),
      'SCOPE_CHANGED','载入期间账号已切换，请重新打开工程');
    return {
      planningVersion:2,
      workspaceRoot:plan?.workspaceRoot??workspaceRoot,
      connection,
      selectedProject: plan?.selectedProject ?? selectedProject,
      dedicatedSnippetName,
      scripts,
      models: models.map((m) => ({
        modelCode: m.modelCode,
        name: m.name,
        minDuration: m.duration.min,
        maxDuration: m.duration.max,
        maxImages: m.referenceImages.maxFiles,
        resolutions: (m.formConfig.find((f) => /^resolution$/i.test(f.field))?.options ?? []).map((o) => String(o.value)),
        aspectRatios: (m.formConfig.find((f) => /^(aspect_ratio|ratio|video_size)$/i.test(f.field))?.options ?? []).map((o) => String(o.value)),
        supportsSound: m.formConfig.some((f) => /^(sound|generate_audio|audio)$/i.test(f.field)),
        requiresLingmengBinding: /^lingmeng-(?:v-)?mv-/i.test(m.modelCode)
      })),
      templates: registry.list().map((t) => ({
        id: t.id,
        name: t.name,
        version: t.version,
        aspectRatio: t.aspectRatio,
        description: t.description,
        body: t.body
      })),
      options: stored.options,
      plan,
      jobs,
      recent: plan ? [] : await this.recentProjects(connection),
      restored: await this.recoveredWorkspaces(connection)
    };
  }

  async archive(sessionId:string,args:ShelfQuery):Promise<ShelfPage> {
    assertCondition(['list','read','save','store'].includes(args.action),'INVALID_INPUT','未知的工程库操作');
    const connection=await this.authBridge.connectionState();
    const allow=(owner:string,id?:number)=>id===undefined?owner==='local':Boolean(Number.isSafeInteger(id)&&id>0&&connection.status==='connected'&&owner===this.ownerScopeFor(connection,id));
    if(args.action==='list'||args.action==='read') return queryShelf(this.dataDir,args,allow);
    const root=await this.resolveWorkspaceRoot(sessionId,args.workspaceDir);
    return this.withLock(root,async()=>{
      const repo=await this.repositoryFor(root);
      const state=await this.ownedState(repo,root);
      const project=state.plan?.selectedProject??state.selectedProject;
      const owner=state.plan?.ownerScope??(project?this.ownerScopeFor(connection,project.id):'local');
      assertCondition(allow(owner,project?.id)&&(!state.plan||state.plan.workspaceRoot===root),'SCOPE_CHANGED','当前账号与工程不一致，未写入档案');
      if(args.action==='save') {
        assertCondition(state.plan && args.revision===state.plan.revision,'REVISION_CONFLICT','请先读取最新稿，再保存快照');
        return singleEntry(await repo.checkpoint(state));
      }
      assertCondition(typeof args.script==='string' && (await listWorkspaceScripts(root)).includes(args.script),'INVALID_INPUT','只能存入该工程根目录的 TXT 或 DOCX 剧本');
      const file=await assertPathInsideWorkspace(root,args.script);
      const info=await stat(file);
      assertCondition(info.isFile()&&info.size<=SCRIPT_MAX,'INVALID_INPUT','原稿必须是 32 MiB 以内的文件');
      return singleEntry(await repo.archiveScript(root,owner,args.script,await readFile(file),project));
    });
  }

  async resolveWorkspaceRoot(sessionId: string, override?: string): Promise<string> {
    const dir = override?.trim() || (await this.getWorkspaceDir(sessionId));
    assertCondition(Boolean(dir), 'INVALID_INPUT', '请先选择有效的制作工程文件夹');
    assertCondition(isAbsolute(dir) && (await stat(dir)).isDirectory(), 'INVALID_INPUT', '请指定本机已有的工程文件夹绝对路径');
    return resolve(dir);
  }

  private normalizeOutputDir(workspaceRoot: string, input?: string): string {
    const workspaceAbs = resolve(workspaceRoot);
    const raw = (typeof input === 'string' ? input.trim() : '') || '匠序/成片与尾帧';
    const target = isAbsolute(raw) ? resolve(raw) : resolve(workspaceAbs, raw);
    if (target !== workspaceAbs && !target.startsWith(workspaceAbs + sep)) {
      throw new JiangxuError('INVALID_INPUT', '成片/尾帧存储文件夹必须位于工程目录内');
    }
    const rel = relative(workspaceAbs, target).replaceAll('\\', '/');
    return rel || '.';
  }

  async ensureOutputDir(
    sessionId: string,
    args: { dir?: string; workspaceDir?: string } = {}
  ): Promise<{ relativeDir: string; absolutePath: string;revision?:string }> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const rel = this.normalizeOutputDir(workspaceRoot, args.dir);
      const absolutePath = join(workspaceRoot, rel);
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      await mkdir(absolutePath,{recursive:true});
      const options = { ...(stored.options as PlanOptions), outputDir: rel };
      const plan=stored.plan&&rel!==stored.options.outputDir?{...stored.plan,revision:planRevision(stored.plan,options)}:stored.plan;
      await repo.saveWorkspaceState({ options, plan });
      if(plan?.revision!==stored.plan?.revision)this.quotesBySession.delete(sessionId);
      this.say(workspaceRoot, `成片/尾帧存储文件夹：${rel}`);
      return { relativeDir: rel, absolutePath,revision:plan?.revision };
    });
  }

  async listProjects(sessionId: string, name = '', workspaceDir?: string): Promise<LingjuProjectSummary[]> {
    await this.resolveWorkspaceRoot(sessionId, workspaceDir);
    const { client, connection } = await this.buildClient({ requireAuth: true });
    if (!client || connection.status !== 'connected') {
      throw new JiangxuError('LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
    }
    return client.listAllManualProjects(name);
  }

  async refreshModels(sessionId: string, workspaceDir?: string): Promise<VideoModelSpec[]> {
    await this.resolveWorkspaceRoot(sessionId, workspaceDir);
    const { client, connection } = await this.buildClient({ requireAuth: true });
    if (!client || connection.status !== 'connected') {
      throw new JiangxuError('LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
    }
    return this.getModelPool(client, connection, true);
  }

  async selectProject(
    sessionId: string,
    args: { projectId: number; workspaceDir?: string; replaceRevision?: string }
  ): Promise<{ selectedProject: LingjuProjectSummary }> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    assertCondition(
      Number.isSafeInteger(args.projectId) && args.projectId > 0,
      'INVALID_INPUT',
      '请选择有效的灵矩手动抽项目'
    );
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      const { client, connection } = await this.buildClient({ requireAuth: true });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const projects = await client!.listAllManualProjects();
      const found = projects.find((p) => p.id === args.projectId);
      assertCondition(
        Boolean(found),
        'INVALID_INPUT',
        `当前账号下未找到手动抽项目 #${args.projectId}`
      );
      const selectedProject = found!;
      if (stored.plan && stored.plan.selectedProject?.id !== selectedProject.id) {
        assertCondition(args.replaceRevision === stored.plan.revision, 'REVISION_CONFLICT', '切换项目会重置编排，请读取最新稿并确认。');
        assertCondition(!stored.plan.selectedProject || stored.plan.ownerScope === this.ownerScopeFor(connection, stored.plan.selectedProject.id), 'SCOPE_CHANGED', '当前账号与原项目不一致，请另选目录。');
        assertCondition(!(await this.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)), 'REVISION_CONFLICT', '迁移工程未核对，请先刷新图库或选择其他目录');
      }
      const plan =
        stored.plan && stored.plan.selectedProject?.id === selectedProject.id
          ? stored.plan
          : null;
      await repo.saveWorkspaceState({
        options: stored.selectedProject && stored.selectedProject.id !== selectedProject.id ? {} : stored.options,
        plan,
        selectedProject
      });
      return { selectedProject };
    });
  }

  /**
   * Re-reads the bound Lingju project's cloud asset library and rebuilds the
   * current plan so newly uploaded character/scene/item/reference images appear
   * in the UI dropdowns immediately.
   */
  async refreshAssets(
    sessionId: string,
    args: { workspaceDir?: string; revision?: string; acknowledgeRestore?: boolean;previewOnly?:boolean;expectedProposal?:string } = {}
  ): Promise<{ plan: ProjectPlan | null; cloudAssetCount: number; notes: string[] }> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      const { client, connection } = await this.buildClient({ requireAuth: true });
      assertCondition(
        client && connection.status === 'connected',
        'LOGIN_REQUIRED',
        connection.message || '请先登录灵矩账号'
      );
      const projectId = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
      assertCondition(projectId, 'INVALID_INPUT', '请先绑定灵矩项目');
      assertCondition(!args.revision || stored.plan?.revision === args.revision, 'REVISION_CONFLICT', '其他窗口已更新计划，请先读取最新稿');
      assertCondition(!stored.plan || stored.plan.ownerScope === this.ownerScopeFor(connection, projectId), 'SCOPE_CHANGED', '已切换账号或项目，不能覆盖旧编排');
      const restore = stored.plan && await this.pendingRestore(workspaceRoot, stored.plan, stored.options, connection);
      if (restore) assertCondition((args.previewOnly===true||args.acknowledgeRestore === true) && args.revision === stored.plan?.revision,
        'REVISION_CONFLICT', '迁移快照需在面板明确确认刷新，不能自动覆盖');
      if(stored.plan && args.previewOnly!==true) assertCondition(args.expectedProposal && args.revision===stored.plan.revision,
        'REVISION_CONFLICT','请先预览最新图库与编排，确认后再采用');
      const storedProject = stored.selectedProject ?? stored.plan?.selectedProject;
      let selectedProject = storedProject?.id === projectId ? storedProject : undefined;
      if (!selectedProject) {
        const projects = await client!.listAllManualProjects();
        selectedProject = projects.find((p) => p.id === projectId) ?? storedProject;
      }
      const modelPool = await this.getModelPool(client!, connection);
      const lib = await client!.listProjectAssets(projectId!);
      let plan = stored.plan;
      if (stored.plan) {
        assertCondition(!lib.notes.some(note => note.includes('未读全')), 'PLATFORM_API_ERROR', '图库没有读取完整，已保留原编排');
        const registry = await this.templates();
        const options = { ...stored.options } as PlanOptions;
        if (restore) options.catalogReview = { ownerScope: stored.plan.ownerScope, scriptDigest: stored.plan.sourceDigest, originalRevision: restore.restoredRevision };
        plan = await buildProjectPlan({
          workspaceRoot,
          ownerScope: stored.plan.ownerScope,
          options,
          selectedProject,
          cloudAssets: lib.items,
          cloudSyncNotes: lib.notes,
          modelPool,
          templates: registry,
          tailFrames: repo.getTailFramesMap()
        });
        assertCondition(plan.sourceDigest === stored.plan.sourceDigest, 'REVISION_CONFLICT', '剧本已变化，未覆盖历史编排，请先单独核对剧本');
        if(args.previewOnly===true) return {plan,cloudAssetCount:lib.items.length,notes:lib.notes};
        if(args.expectedProposal!==undefined) assertCondition(args.expectedProposal===plan.revision && args.revision===stored.plan.revision,
          'REVISION_CONFLICT','图库或编排已变化，未覆盖原计划，请重新预览');
        const original=await readFile(await assertPathInsideWorkspace(workspaceRoot,plan.scriptName));
        assertCondition(sha256Hex(original)===plan.sourceDigest,'REVISION_CONFLICT','剧本已变化，请重新核对');
        await repo.archiveScript(workspaceRoot,plan.ownerScope,plan.scriptName,original,plan.selectedProject);
        await repo.saveWorkspaceState({ options, plan });
        this.quotesBySession.delete(sessionId);
      } else {
        if(args.previewOnly!==true)await repo.saveWorkspaceState({ options: stored.options, plan: null, selectedProject });
      }
      this.say(workspaceRoot, `已重新读取云端资产 ${lib.items.length} 张`);
      return { plan: plan ?? null, cloudAssetCount: lib.items.length, notes: lib.notes };
    });
  }

  async buildPlan(
    sessionId: string,
    args: {
      script: string;
      previewOnly?: boolean;
      expectedRevision?: string | null;
      expectedProposal?: string;
      mode?: 'workbench' | 'flexible';
      templateId?: string;
      episodeSelection?: number[] | string;
      allowMissingAssets?: boolean;
      outputDir?: string;
      snippetStrategy?: 'episode' | 'dedicated';
      modelCode?: string;
      aspectRatio?: string;
      resolution?: string;
      sound?: 'on' | 'off';
      maxSeconds?: number;
      customStyle?: string;
      projectId?: number;
      workspaceDir?: string;
    }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);

      if(stored.plan && args.previewOnly!==true) assertCondition(typeof args.expectedProposal==='string' && args.expectedRevision===stored.plan.revision,
        'REVISION_CONFLICT','已有编排，请先预览并核对两个版本，原稿未覆盖');
      if (args.expectedRevision!==undefined) assertCondition((stored.plan?.revision??null)===args.expectedRevision,
        'REVISION_CONFLICT','其他窗口已更新编排，请重读后再预览');
      if (stored.plan?.selectedProject) {
        const connection = await this.authBridge.connectionState();
        assertCondition(connection.status === 'connected' && stored.plan.ownerScope === this.ownerScopeFor(connection,stored.plan.selectedProject.id), 'SCOPE_CHANGED', '当前账号与已绑定工程不一致，已保留原计划');
        assertCondition(!(await this.pendingRestore(workspaceRoot,stored.plan,stored.options,connection)), 'REVISION_CONFLICT', '请先通过刷新图库并重排确认迁移工程');
      }
      const mode: 'workbench' | 'flexible' = args.mode ?? stored.options.mode ?? 'workbench';
      const templateId = args.templateId ?? stored.options.templateId ?? this.cfg.defaultTemplateId;
      const episodeSelection = parseEpisodeSelection(
        args.episodeSelection !== undefined ? args.episodeSelection : stored.options.episodeSelection
      );

      const options: PlanOptions = {
        script: args.script,
        mode,
        templateId,
        episodeSelection,
        allowMissingAssets: args.allowMissingAssets ?? stored.options.allowMissingAssets ?? false,
        outputDir: this.normalizeOutputDir(workspaceRoot, args.outputDir ?? stored.options.outputDir),
        snippetStrategy: args.snippetStrategy ?? stored.options.snippetStrategy ?? 'episode',
        modelCode: args.modelCode === '' ? undefined : args.modelCode ?? stored.options.modelCode,
        aspectRatio: args.aspectRatio ?? stored.options.aspectRatio ?? this.cfg.defaultAspectRatio,
        resolution: args.resolution ?? stored.options.resolution ?? this.cfg.defaultResolution,
        sound: args.sound ?? stored.options.sound ?? 'on',
        maxSeconds: args.maxSeconds ?? stored.options.maxSeconds ?? this.cfg.defaultMaxSeconds,
        customStyle: args.customStyle ?? stored.options.customStyle,
        bindings: stored.options.script === args.script ? stored.options.bindings : undefined,
        extras: stored.options.script === args.script ? stored.options.extras : undefined,
        blockingPlates: stored.options.script === args.script ? stored.options.blockingPlates : undefined,
        catalogReview: stored.options.script === args.script ? stored.options.catalogReview : undefined,
        edits: stored.options.script === args.script ? stored.options.edits : undefined
      };

      const { client, connection } = await this.buildClient({});
      let selectedProject: LingjuProjectSummary | undefined;
      let cloudAssets: CatalogAsset[] = [];
      let cloudSyncNotes: string[] = [];
      let ownerScope = stored.plan?.ownerScope ?? 'local';
      let modelPool: VideoModelSpec[] = [];

      if (client && connection.status === 'connected') {
        const targetId = args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
        const storedProject = stored.selectedProject ?? stored.plan?.selectedProject;
        if (targetId && storedProject?.id === targetId) {
          selectedProject = storedProject;
        } else if (targetId) {
          const projects = await client.listAllManualProjects();
          selectedProject = projects.find((p) => p.id === targetId);
        }

        modelPool = await this.getModelPool(client, connection);

        if (selectedProject) {
          const scope = this.ownerScopeFor(connection, selectedProject.id);
          ownerScope = scope;
          this.say(workspaceRoot, '正在同步灵矩项目的角色、场景、物品和参考图');
          try {
            const lib = await client.listProjectAssets(selectedProject.id);
            cloudAssets = lib.items;
            cloudSyncNotes = lib.notes;
          } catch (err) {
            cloudSyncNotes = [`云端图库同步部分失败：${err instanceof Error ? err.message : String(err)}`];
          }
        }
      }

      if(stored.plan?.selectedProject) {
        assertCondition(selectedProject && selectedProject.id===stored.plan.selectedProject.id && ownerScope===stored.plan.ownerScope,
          'SCOPE_CHANGED','当前项目或连接已变化，原计划未覆盖');
        assertCondition(!cloudSyncNotes.some(n=>/未读全|同步部分失败/.test(n)),'PLATFORM_API_ERROR','在线图库读取不完整，已保留原计划');
      }
      if(args.projectId!==undefined) assertCondition(selectedProject?.id===args.projectId,'SCOPE_CHANGED','未能核实目标项目');
      const registry = await this.templates();
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope,
        options,
        selectedProject,
        cloudAssets,
        cloudSyncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });

      if(args.previewOnly===true) return plan;
      if(args.expectedProposal!==undefined) assertCondition(args.expectedProposal===plan.revision && args.expectedRevision!==undefined,
        'REVISION_CONFLICT','资产、设置或剧本已变化，请重新预览');
      const original=await readFile(await assertPathInsideWorkspace(workspaceRoot,plan.scriptName));
      assertCondition(sha256Hex(original)===plan.sourceDigest,'REVISION_CONFLICT','原剧本已变化，未保存本次计划');
      await repo.archiveScript(workspaceRoot,plan.ownerScope,plan.scriptName,original,plan.selectedProject);
      await repo.saveWorkspaceState({ options, plan });
      this.quotesBySession.delete(sessionId);
      this.say(workspaceRoot, `编排完成：共 ${plan.shots.length} 段`);
      return plan;
    });
  }

  async bindReference(
    sessionId: string,
    args: { revision: string; shotId: string; slotKey: string; refKey: string; scope?: 'shot' | 'scene' | 'episode' | 'all'; workspaceDir?: string }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const shot = stored.plan.shots.find((s) => s.id === args.shotId);
      assertCondition(shot, 'INVALID_INPUT', `找不到镜头段：${args.shotId}`);
      const targetSlot = shot.references.find((r) => r.slotKey === args.slotKey && !r.locked);
      assertCondition(targetSlot, 'INVALID_INPUT', `该参考槽位不可手动绑定：${args.slotKey}`);
      if (args.refKey) {
        const catalogAsset = stored.plan.assetsCatalog.find((a) => a.refKey === args.refKey);
        const allowedByKind =
          Boolean(catalogAsset) &&
          (catalogAsset!.kind === targetSlot.kind ||
            (catalogAsset!.source === 'local' && catalogAsset!.kind === 'reference'));
        assertCondition(
          targetSlot.choices.includes(args.refKey) || allowedByKind,
          'INVALID_INPUT',
          `所选图片不属于该槽位候选：${args.refKey}`
        );
      }
      const bindings: Record<string, Record<string, string>> = {
        ...(stored.options.bindings ?? {}),
        [args.shotId]: {
          ...(stored.options.bindings?.[args.shotId] ?? {}),
          [args.slotKey]: args.refKey
        }
      };
      const scope = args.scope ?? 'shot';
      assertCondition(['shot', 'scene', 'episode', 'all'].includes(scope), 'INVALID_INPUT', '请选择有效的配图范围');
      for (const otherShot of stored.plan.shots) {
        if (scope === 'shot' || otherShot.id === shot.id) continue;
        if (scope !== 'all' && otherShot.episode !== shot.episode) continue;
        if (scope === 'scene' && otherShot.scene !== shot.scene) continue;
        if (targetSlot.kind === 'scene' && otherShot.timeOfDay !== shot.timeOfDay) continue;
        const hasSlot = otherShot.references.some((r) => r.kind === targetSlot.kind && r.slotKey === args.slotKey && !r.locked);
        if (!hasSlot) continue;
        bindings[otherShot.id] = {
          ...(bindings[otherShot.id] ?? stored.options.bindings?.[otherShot.id] ?? {}),
          [args.slotKey]: args.refKey
        };
      }
      const options: PlanOptions = { ...(stored.options as PlanOptions), bindings };

      // Reuse selectedProject/assets catalog from stored plan without requiring network if offline
      const registry = await this.templates();
      let modelPool: VideoModelSpec[] = [];
      const { client, connection } = await this.buildClient({});
      if (client && connection.status === 'connected') {
        try {
          modelPool = await this.getModelPool(client, connection);
        } catch {
          modelPool = [];
        }
      }
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope: stored.plan.ownerScope,
        options,
        selectedProject: stored.plan.selectedProject,
        cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        cloudSyncNotes: stored.plan.syncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });
      assertCondition(plan.sourceDigest===stored.plan.sourceDigest,'REVISION_CONFLICT','剧本已改变，请先预览新版编排');
      await repo.saveWorkspaceState({ options, plan });
      return plan;
    });
  }

  async addExtraReference(
    sessionId: string,
    args: { revision: string; shotId: string; refKey: string; workspaceDir?: string }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const shot = stored.plan.shots.find((s) => s.id === args.shotId);
      assertCondition(shot, 'INVALID_INPUT', `找不到镜头段：${args.shotId}`);
      const catalogKeys = new Set(stored.plan.assetsCatalog.map((a) => a.refKey));
      assertCondition(catalogKeys.has(args.refKey), 'INVALID_INPUT', `参考图不存在：${args.refKey}`);
      const currentExtras = stored.options.extras?.[args.shotId] ?? [];
      const nextExtras = [...new Set([...currentExtras, args.refKey])];
      const options: PlanOptions = {
        ...(stored.options as PlanOptions),
        extras: {
          ...(stored.options.extras ?? {}),
          [args.shotId]: nextExtras
        }
      };
      const registry = await this.templates();
      let modelPool: VideoModelSpec[] = [];
      const { client, connection } = await this.buildClient({});
      if (client && connection.status === 'connected') {
        try {
          modelPool = await this.getModelPool(client, connection);
        } catch {
          modelPool = [];
        }
      }
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope: stored.plan.ownerScope,
        options,
        selectedProject: stored.plan.selectedProject,
        cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        cloudSyncNotes: stored.plan.syncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });
      assertCondition(plan.sourceDigest===stored.plan.sourceDigest,'REVISION_CONFLICT','剧本已改变，请先预览新版编排');
      await repo.saveWorkspaceState({ options, plan });
      return plan;
    });
  }

  async removeExtraReference(
    sessionId: string,
    args: { revision: string; shotId: string; refKey: string; workspaceDir?: string }
  ): Promise<ProjectPlan> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const currentExtras = stored.options.extras?.[args.shotId] ?? [];
      const options: PlanOptions = {
        ...(stored.options as PlanOptions),
        extras: {
          ...(stored.options.extras ?? {}),
          [args.shotId]: currentExtras.filter((k) => k !== args.refKey)
        }
      };
      const registry = await this.templates();
      let modelPool: VideoModelSpec[] = [];
      const { client, connection } = await this.buildClient({});
      if (client && connection.status === 'connected') {
        try {
          modelPool = await this.getModelPool(client, connection);
        } catch {
          modelPool = [];
        }
      }
      const plan = await buildProjectPlan({
        workspaceRoot,
        ownerScope: stored.plan.ownerScope,
        options,
        selectedProject: stored.plan.selectedProject,
        cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        cloudSyncNotes: stored.plan.syncNotes,
        modelPool,
        templates: registry,
        tailFrames: repo.getTailFramesMap()
      });
      assertCondition(plan.sourceDigest===stored.plan.sourceDigest,'REVISION_CONFLICT','剧本已改变，请先预览新版编排');
      await repo.saveWorkspaceState({ options, plan });
      return plan;
    });
  }

  async updateDirection(
    sessionId: string,
    args: { revision: string; shotId: string; direction: string; prefix?: string; source?: string; workspaceDir?: string }
  ): Promise<ProjectPlan> {
    return this.saveEdits(sessionId, args, [{ ...args, id: args.shotId }], false);
  }

  private async saveEdits(sessionId: string, args: { workspaceDir?: string; revision: string },
    rows: Parameters<typeof applyDirectionEdits>[2], ai: boolean): Promise<ProjectPlan> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      const state = applyDirectionEdits(stored.plan, stored.options as PlanOptions, rows, ai);
      await repo.saveWorkspaceState(state);
      this.quotesBySession.delete(sessionId);
      return state.plan;
    });
  }

  async quoteBatch(
    sessionId: string,
    args: { revision: string; shotIds: string[]; projectId: number; workspaceDir?: string }
  ): Promise<BatchQuote> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === args.revision, 'REVISION_CONFLICT', '稿件已更新，请刷新后重试');
      assertCondition(
        stored.plan.selectedProject?.id === args.projectId,
        'SCOPE_CHANGED',
        '目标项目已变化，请重新匹配项目并编排'
      );
      const { client, connection } = await this.buildClient({ requireAuth: true });
      assertCondition(client && connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
      const ownerScope = this.ownerScopeFor(connection, args.projectId);
      assertCondition(
        stored.plan.ownerScope === ownerScope,
        'SCOPE_CHANGED',
        '工程所属账号或项目已变化，请重新编排'
      );
      const modelPool = await this.getModelPool(client!, connection);
      assertCondition(!(await this.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)), 'REVISION_CONFLICT', '请先在面板刷新并复核恢复的历史图库');
      const chosen = new Set(args.shotIds);
      assertCondition(!stored.plan.shots.some(s=>chosen.has(s.id)&&s.issues.some(i=>i.code==='EDIT_NEEDS_REVIEW')),'REVISION_CONFLICT','请先核对并保存变更后的手工分镜');
      const refs = stored.plan.shots.filter(s => chosen.has(s.id)).flatMap(s => s.references).filter(r => r.source === 'cloud');
      if (refs.length) {
        const live = await client.listProjectAssets(args.projectId);
        const catalog = new Map(live.items.map(a => [a.refKey, a]));
        for (const r of refs) {
          const asset = catalog.get(r.refKey);
          assertCondition(asset && asset.url === r.url && asset.digest === r.digest, 'REVISION_CONFLICT', `云端参考图已变化或不可见：${r.label}，请先刷新图库并重排`);
        }
      }
      this.say(workspaceRoot, '正在上传参考图并核算积分');
      const uploader = new LingjuUploader(client!, this.fetchImpl, this.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      const batch = await createBatchQuote(
        {
          workspaceRoot,
          ownerScope,
          project: stored.plan.selectedProject!,
          client: client!,
          uploader,
          bindingManager,
          repository: repo,
          modelPool
        },
        stored.plan,
        args.shotIds
      );
      assertCondition(connection.points == null || connection.points >= batch.totalPoints,
        'BUDGET_EXCEEDED', '当前可用积分低于本批最高报价，请减少勾选数量');
      this.quotesBySession.set(sessionId, { batch: structuredClone(batch), workspaceRoot, accountId: connection.accountId });
      return batch;
    });
  }

  async submitBatch(
    sessionId: string,
    args: { token: string; maxBudgetPoints: number; workspaceDir?: string }
  ): Promise<{ submitted: VideoJobRecord[]; failed: { shotId: string; error: string }[] }> {
    const cached = this.quotesBySession.get(sessionId);
    assertCondition(cached && cached.batch.token === args.token && Date.now() < cached.batch.expiresAt,
      'QUOTE_EXPIRED', '报价已失效，请重新核算');
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    assertCondition(cached!.workspaceRoot === workspaceRoot, 'SCOPE_CHANGED', '工作区已切换，请重新核算');
    this.quotesBySession.delete(sessionId);

    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      assertCondition(stored.plan, 'INVALID_INPUT', '请先生成编排');
      assertCondition(stored.plan.revision === cached!.batch.planRevision, 'REVISION_CONFLICT', '稿件已变化，请重新核算');
      const { client, connection } = await this.buildClient({ requireAuth: true });
      assertCondition(client && connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
      const ownerScope = this.ownerScopeFor(connection, cached.batch.project.id);
      assertCondition(ownerScope === cached.batch.ownerScope && stored.plan.ownerScope === ownerScope &&
        stored.plan.selectedProject?.id === cached.batch.project.id && cached.accountId === connection.accountId,
        'SCOPE_CHANGED', '核价后账号、服务器或项目已切换，请重新核价');
      assertCondition(connection.points == null || connection.points >= cached.batch.totalPoints,
        'BUDGET_EXCEEDED', '当前可用积分低于本批报价，请重新核价');
      const modelPool = await this.getModelPool(client!, connection);
      const uploader = new LingjuUploader(client!, this.fetchImpl, this.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      return submitBatchQuote(
        {
          workspaceRoot,
          ownerScope,
          project: cached!.batch.project,
          client: client!,
          uploader,
          bindingManager,
          repository: repo,
          modelPool
        },
        stored.plan,
        cached!.batch,
        args.token,
        args.maxBudgetPoints,
        { onProgress: (msg) => this.say(workspaceRoot, msg) }
      );
    });
  }

  async syncJobs(
    sessionId: string,
    args: { downloadVideos?: boolean; outputDir?: string; workspaceDir?: string } = {}
  ): Promise<VideoJobRecord[]> {
    return (await this.syncReport(sessionId, args)).jobs;
  }

  async syncReport(sessionId: string, args: { workspaceDir?: string; projectId?: number; downloadVideos?: boolean; outputDir?: string; pollOnly?: boolean } = {}, signal?: AbortSignal): Promise<SyncBatchResult> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const stored = await this.ownedState(repo,workspaceRoot);
      const { client, connection } = await this.buildClient({ requireAuth: true, signal });
      assertCondition(client && connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
      const projectId = stored.plan?.selectedProject?.id;
      assertCondition(projectId, 'INVALID_INPUT', '请先选择灵矩项目并生成编排');
      const ownerScope = this.ownerScopeFor(connection, projectId);
      assertCondition(stored.plan?.ownerScope === ownerScope && (args.projectId === undefined || args.projectId === projectId), 'SCOPE_CHANGED', '账号或项目已变化，请先重新编排');
      const extract = !args.pollOnly && args.downloadVideos === true;
      if (extract) assertCondition(!(await this.pendingRestore(workspaceRoot, stored.plan!, stored.options, connection)), 'REVISION_CONFLICT', '请先复核迁移图库，普通下载可直接使用');
      const modelPool = extract ? await this.getModelPool(client, connection) : [];
      const uploader = new LingjuUploader(client!, this.fetchImpl, this.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      const outputDir = this.normalizeOutputDir(
        workspaceRoot,
        args.outputDir ?? (stored.options as PlanOptions).outputDir
      );
      const options: PlanOptions = { ...(stored.options as PlanOptions), outputDir };
      const syncResult = await syncOwnerJobs(
        {
          workspaceRoot,
          ownerScope,
          project: stored.plan!.selectedProject!,
          client: client!,
          uploader,
          bindingManager,
          repository: repo,
          modelPool,
          planDir: outputDir
        },
        {
          downloadVideos: extract, pollOnly: Boolean(args.pollOnly), signal,
          ffmpegPath: this.cfg.ffmpegPath, fetchImpl: this.fetchImpl,
          plan: stored.plan ?? undefined,
          onProgress: (msg: string) => this.say(workspaceRoot, msg)
        }
      );
      let planToSave = stored.plan;
      if (syncResult.extractedTails.length > 0 && stored.plan) {
        // Rebuild plan so continuation shots unlock tail frame slots
        const registry = await this.templates();
        assertCondition(sha256Hex(await readFile(await assertPathInsideWorkspace(workspaceRoot,stored.plan.scriptName)))===stored.plan.sourceDigest,
          'REVISION_CONFLICT','剧本已更新，原计划未被尾帧同步覆盖，请重新预览');
        planToSave = await buildProjectPlan({
          workspaceRoot,
          ownerScope,
          options,
          selectedProject: stored.plan.selectedProject,
          cloudAssets: stored.plan.assetsCatalog.filter((a) => a.source === 'cloud'),
          cloudSyncNotes: stored.plan.syncNotes,
          modelPool,
          templates: registry,
          tailFrames: repo.getTailFramesMap()
        });
      }
      if(planToSave && stored.plan) assertCondition(planToSave.sourceDigest===stored.plan.sourceDigest,'REVISION_CONFLICT','同步期间剧本已变，当前计划未覆盖');
      const outputDirChanged = outputDir !== (stored.options as PlanOptions).outputDir;
      if(outputDirChanged&&planToSave)planToSave={...planToSave,revision:planRevision(planToSave,options)};
      if (extract && (syncResult.extractedTails.length > 0 || outputDirChanged)) {
        await repo.saveWorkspaceState({ options, plan: planToSave });
      }
      return syncResult;
    });
  }

  async ensureSnippet(sessionId: string, args: { workspaceDir?: string } = {}): Promise<{ id: number; name: string }> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const stored = await this.ownedState(await this.repositoryFor(workspaceRoot),workspaceRoot);
      assertCondition(stored.plan?.selectedProject, 'INVALID_INPUT', '请先选择灵矩项目并生成编排');
      const { client, connection } = await this.buildClient({ requireAuth: true });
      assertCondition(client && connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');
      const ownerScope = this.ownerScopeFor(connection, stored.plan.selectedProject.id);
      const modelPool = await this.getModelPool(client!, connection);
      const uploader = new LingjuUploader(client!, this.fetchImpl, this.cfg.extraMediaHosts ?? []);
      const bindingManager = new LingmengBindingManager(client!);
      const repo = await this.repositoryFor(workspaceRoot);
      return ensureDedicatedSnippet({
        workspaceRoot,
        ownerScope,
        project: stored.plan.selectedProject,
        client: client!,
        uploader,
        bindingManager,
        repository: repo,
        modelPool
      });
    });
  }

  async downloadVideos(sessionId: string, args: { workspaceDir?: string; projectId?: number; outputDir?: string; requestIds?: string[]; all?: boolean }, signal?: AbortSignal): Promise<DownloadReport> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repository = await this.repositoryFor(workspaceRoot);
      const state = await this.ownedState(repository,workspaceRoot);
      const project = state.selectedProject ?? state.plan?.selectedProject;
      assertCondition(project && (args.projectId === undefined || args.projectId === project.id), 'SCOPE_CHANGED', '请核对当前项目后重新下载');
      const { connection } = await this.buildClient({ requireAuth: true, signal });
      assertCondition(connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请登录灵矩');
      const scope = this.ownerScopeFor(connection, project.id);
      const ids = args.requestIds;
      assertCondition(args.all === true ? ids === undefined : Array.isArray(ids) && ids.length > 0 && new Set(ids).size === ids.length,
        'INVALID_INPUT', '请明确选择下载的回执，或选择全部成功成片');
      const wanted = ids && new Set(ids);
      const jobs = repository.listJobsByOwner(scope).filter((j) => j.projectId === project.id && j.status === 'succeeded' && (!wanted || wanted.has(j.requestId)));
      assertCondition(jobs.length && (!wanted || jobs.length === wanted.size), 'INVALID_INPUT', '没有匹配的成功版本，请核对项目与回执');
      return downloadFinishedVideos({ workspaceRoot, jobs, repository, signal,
        outputDir: this.normalizeOutputDir(workspaceRoot, args.outputDir ?? state.options.outputDir),
        fetchImpl: this.fetchImpl, extraAllowedHosts: this.cfg.extraMediaHosts });
    });
  }

  async setBlockingPlate(sessionId: string, args: { workspaceDir?: string; revision: string; shotId: string; action: 'render' | 'remove' }, signal?: AbortSignal) {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    return this.withLock(workspaceRoot, async () => {
      const repo = await this.repositoryFor(workspaceRoot);
      const { plan, options } = await this.ownedState(repo,workspaceRoot);
      assertCondition(plan && plan.revision === args.revision, 'REVISION_CONFLICT', '请先读取最新稿');
      const shot = plan.shots.find((s) => s.id === args.shotId);
      assertCondition(shot && ['render', 'remove'].includes(args.action), 'INVALID_INPUT', '请选择有效的白模操作及镜头');
      assertCondition(sha256Hex(await readFile(await assertPathInsideWorkspace(workspaceRoot, plan.scriptName))) === plan.sourceDigest,
        'REVISION_CONFLICT', '剧本已变化，请重新编排后操作');
      const blockingPlates = { ...options.blockingPlates };
      if (args.action === 'remove') delete blockingPlates[shot.id];
      else {
        const file = await renderBlockingPlate(workspaceRoot, shot, plan.colors, { signal });
        blockingPlates[shot.id] = { ...file, layoutDigest: sha256Hex([shot.positions, plan.colors]) };
      }
      const updated = { ...options, blockingPlates } as PlanOptions;
      const { client, connection } = await this.buildClient({ signal });
      assertCondition(!plan.selectedProject || (client && this.ownerScopeFor(connection, plan.selectedProject.id) === plan.ownerScope),
        'SCOPE_CHANGED', '账号或项目已变化，请重新核对');
      const next = await buildProjectPlan({ workspaceRoot, ownerScope: plan.ownerScope, options: updated,
        templates: await this.templates(), modelPool: client ? await this.getModelPool(client, connection) : [],
        selectedProject: plan.selectedProject, cloudAssets: plan.assetsCatalog.filter((a) => a.source === 'cloud'),
        cloudSyncNotes: plan.syncNotes, tailFrames: repo.getTailFramesMap() });
      const target = next.shots.find((s) => s.id === shot.id);
      assertCondition(target && next.sourceDigest === plan.sourceDigest && next.planKey === plan.planKey && target.beats.map(b => b.text).join('\n') === shot.beats.map(b => b.text).join('\n'),
        'REVISION_CONFLICT', '剧本或切段已变化，请重新编排后操作');
      await repo.saveWorkspaceState({ options: updated, plan: next });
      this.quotesBySession.delete(sessionId);
      return { revision: next.revision, shotId: target.id, localPath: blockingPlates[shot.id]?.relativePath, issues: target.issues };
    });
  }

  async queuePreview(sessionId: string, args: {workspaceDir?:string; limit?:number; shotIds?:string[]; offset?:number}) {
    const view = await this.getView(sessionId, args.workspaceDir);
    assertCondition(view.plan, 'INVALID_INPUT', '请先载入工程并编排');
    const { plan, jobs } = view;
    assertCondition(plan.selectedProject && view.connection.status === 'connected' && plan.ownerScope === this.ownerScopeFor(view.connection, plan.selectedProject.id), 'SCOPE_CHANGED', '请先核对账号和项目');
    const restored = await this.pendingRestore(view.workspaceRoot, plan, view.options, view.connection);
    const q = planQueue(plan, jobs, { ids: args.shotIds ?? plan.shots.map(s => s.id), limit: args.limit ?? 3 });
    const start = Math.max(0, args.offset ?? 0);
    return { projectId: plan.selectedProject.id, revision: q.revision, counts: q.counts, needsCatalogRefresh: !!restored,
      next: restored ? [] : q.next, total: q.rows.length, rows: q.rows.slice(start, start + 30), offset: start };
  }

  async inspectAssets(sessionId: string, args: { workspaceDir?: string; online?: boolean; offset?: number; query?: string }, signal?: AbortSignal) {
    const root = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const {plan, selectedProject} = await this.ownedState(await this.repositoryFor(root),root);
    const project = selectedProject ?? plan?.selectedProject;
    const local = await scanLocalAssets(root);
    let cloud = plan?.assetsCatalog.filter(a => a.source === 'cloud') ?? [];
    let notes: string[] = [];
    if (args.online) {
      const {connection, client} = await this.buildClient({requireAuth:true, signal});
      assertCondition(client && connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请登录灵矩');
      assertCondition(project && (!plan || plan.ownerScope === this.ownerScopeFor(connection, project.id)), 'SCOPE_CHANGED', '请先核对账号和当前工程项目');
      const library = await client.listProjectAssets(project.id);
      cloud = library.items; notes = library.notes;
    }
    const count = (assets: CatalogAsset[]) => Object.fromEntries(['character','scene','item','reference'].map(kind => [kind, assets.filter(a=>a.kind===kind).length]));
    const key = (kind: string, id: string) => `${kind}:${id}`;
    const current = new Map(cloud.map(a => [key(a.kind,a.id),a]));
    const changed = (plan?.assetsCatalog ?? []).filter(a => a.source === 'cloud' && current.get(key(a.kind,a.id))?.url !== a.url);
    const query = String(args.query ?? '').trim().toLowerCase();
    const hits = [...local, ...cloud].filter(a => !query || `${a.label} ${a.baseName}`.toLowerCase().includes(query));
    const start = Math.max(0, args.offset ?? 0);
    return {projectId: project?.id, revision: plan?.revision, online: Boolean(args.online), local: count(local), cloud: count(cloud),
      staleCloudCount: changed.length, notes, total: hits.length, offset:start,
      items:hits.slice(start,start+25).map(({kind,source,label,refKey})=>({kind,source,label,refKey}))};
  }

  async previewLocalImage(
    sessionId: string,
    args: { localPath: string; workspaceDir?: string }
  ): Promise<{ dataUri: string }> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const { plan } = await this.ownedState(await this.repositoryFor(workspaceRoot),workspaceRoot);
    const ref = plan?.shots.flatMap((s) => s.references).find((r) => r.localPath && r.localPath === args.localPath) ??
      plan?.assetsCatalog.find(a => a.source === 'local' && a.localPath === args.localPath && a.digest);
    assertCondition(ref && /\.(png|jpe?g|webp)$/i.test(args.localPath), 'INVALID_INPUT', '只可预览当前编排已绑定或已纳入本地图库的参考图');
    const abs = await assertPathInsideWorkspace(workspaceRoot, args.localPath);
    const info = await stat(abs);
    assertCondition(info.isFile() && info.size <= 25 * 1024 * 1024, 'INVALID_INPUT', '图片不可用或超过 25 MiB');
    const bytes = await readFile(abs);
    const media = detectMediaFormat(bytes);
    assertCondition(media.category === 'image', 'INVALID_INPUT', '文件不是可预览的图片');
    assertCondition(!ref.digest || sha256Hex(bytes) === ref.digest, 'REVISION_CONFLICT', '图片已更改，请重新编排');
    return { dataUri: `data:${media.mime};base64,${bytes.toString('base64')}` };
  }

  /**
   * Scans an external/local asset folder (角色图/场景图/道具图/参考图) and uploads
   * each image to Lingju project's corresponding asset management category:
   * /api/character/submitTask, /api/scene/submitTask, /api/item/submitTask, /api/reference-img/submitTask.
   */
  async uploadAssetFolder(
    sessionId: string,
    args: {
      folderPath: string;
      projectId?: number;
      defaultKind?: AssetKind;
      skipExisting?: boolean;
      dryRun?: boolean;
      expectedScanDigest?: string;
      verifyListed?: boolean;
      workspaceDir?: string;
    }
  ): Promise<import('../lingju/assets.ts').AssetUploadReport> {
    assertCondition(
      typeof args.folderPath === 'string' && args.folderPath.trim().length > 0,
      'INVALID_INPUT',
      '请提供要扫描上传的本地资产文件夹路径'
    );
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const folderPath = isAbsolute(args.folderPath)
      ? resolve(args.folderPath)
      : resolve(workspaceRoot, args.folderPath);

    const repo = await this.repositoryFor(workspaceRoot);
    const stored = await this.ownedState(repo,workspaceRoot);

    if (args.dryRun) {
      const scan = await scanAssetFolder(folderPath, { defaultKind: args.defaultKind });
      return {
        projectId:
          args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id ?? 0,
        scanDigest: scanDigest(scan, args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id ?? 0),
        folderPath: scan.folderPath,
        dryRun: true,
        total: scan.items.length,
        uploaded: 0,
        skipped: 0,
        failed: 0,
        warnings: scan.warnings,
        items: scan.items.map((item) => ({ ...item, status: 'planned' as const }))
      };
    }

    const { client, connection } = await this.buildClient({ requireAuth: true });
    assertCondition(client && connection.status === 'connected', 'LOGIN_REQUIRED', connection.message || '请先登录灵矩账号');

    let projectId =
      args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    if (!projectId) {
      const projects = await client!.listAllManualProjects();
      if (projects.length === 1) {
        projectId = projects[0]!.id;
      }
    }
    assertCondition(
      Boolean(projectId && Number.isSafeInteger(projectId) && projectId > 0),
      'INVALID_INPUT',
      '请先在上方项目列表中点击选择一个目标项目，再上传资产'
    );

    const boundProject = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(!boundProject || boundProject === projectId, 'SCOPE_CHANGED', '目标与当前绑定项目不同，已停止上传');
    if (stored.plan?.selectedProject) {
      assertCondition(this.ownerScopeFor(connection,projectId!) === stored.plan.ownerScope, 'SCOPE_CHANGED', '账号或项目已切换，已停止上传');
      assertCondition(!(await this.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)), 'REVISION_CONFLICT', '请先刷新并复核迁移图库');
    }
    const uploader = new LingjuUploader(client!, this.fetchImpl, this.cfg.extraMediaHosts ?? []);
    this.say(workspaceRoot, '正在扫描本地资产文件夹并上传至灵矩项目资产库');
    return uploadAssetFolderToLingju({
      client: client!,
      uploader,
      projectId: projectId!,
      folderPath,
      defaultKind: args.defaultKind,
      skipExisting: args.skipExisting,
      expectedScanDigest: args.expectedScanDigest,
      dryRun: false,
      verifyListed: args.verifyListed,
      onProgress: (msg) => this.say(workspaceRoot, msg)
    });
  }

  async uploadSingleAsset(
    sessionId: string,
    args: {
      filePath: string;
      kind?: AssetKind;
      name?: string;
      projectId?: number;
      verifyListed?: boolean;
      workspaceDir?: string;
    }
  ): Promise<import('../lingju/assets.ts').SingleAssetUploadResult> {
    assertCondition(
      typeof args.filePath === 'string' && args.filePath.trim().length > 0,
      'INVALID_INPUT',
      '请提供要上传的本地图片文件路径'
    );
    const kind: AssetKind = args.kind ?? 'character';
    assertCondition(
      ['character', 'scene', 'item', 'reference'].includes(kind),
      'INVALID_INPUT',
      `不支持的资产类别：${String(kind)}`
    );
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const filePath = isAbsolute(args.filePath)
      ? resolve(args.filePath)
      : resolve(workspaceRoot, args.filePath);
    const repo = await this.repositoryFor(workspaceRoot);
    const stored = await this.ownedState(repo,workspaceRoot);
    const { client, connection } = await this.buildClient({ requireAuth: true });
    assertCondition(
      client && connection.status === 'connected',
      'LOGIN_REQUIRED',
      connection.message || '请先登录灵矩账号'
    );
    let projectId =
      args.projectId ?? stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    if (!projectId) {
      const projects = await client!.listAllManualProjects();
      if (projects.length === 1) projectId = projects[0]!.id;
    }
    assertCondition(
      Boolean(projectId && Number.isSafeInteger(projectId) && projectId > 0),
      'INVALID_INPUT',
      '请先在上方项目列表中点击选择一个目标项目，再上传补充资产'
    );
    const boundProject = stored.selectedProject?.id ?? stored.plan?.selectedProject?.id;
    assertCondition(!boundProject || boundProject === projectId, 'SCOPE_CHANGED', '目标与当前绑定项目不同，已停止上传');
    if (stored.plan?.selectedProject) {
      assertCondition(this.ownerScopeFor(connection,projectId!) === stored.plan.ownerScope, 'SCOPE_CHANGED', '账号或项目已切换，已停止上传');
      assertCondition(!(await this.pendingRestore(workspaceRoot, stored.plan, stored.options, connection)), 'REVISION_CONFLICT', '请先刷新并复核迁移图库');
    }
    const uploader = new LingjuUploader(client!, this.fetchImpl, this.cfg.extraMediaHosts ?? []);
    this.say(workspaceRoot, '正在上传补充资产至灵矩项目资产库');
    return uploadSingleAssetToLingju({
      client: client!,
      uploader,
      projectId: projectId!,
      filePath,
      kind,
      name: args.name,
      verifyListed: args.verifyListed,
      onProgress: (msg) => this.say(workspaceRoot, msg)
    });
  }

  async uploadSingleAssetData(
    sessionId: string,
    args: {
      fileName: string;
      dataBase64: string;
      kind?: AssetKind;
      name?: string;
      projectId?: number;
      verifyListed?: boolean;
      workspaceDir?: string;
    }
  ): Promise<import('../lingju/assets.ts').SingleAssetUploadResult> {
    assertCondition(
      typeof args.fileName === 'string' && args.fileName.trim().length > 0,
      'INVALID_INPUT',
      '请选择要上传的本地图片文件'
    );
    const cleanName = args.fileName.trim().replace(/[\\/:*?"<>|]/g, '_');
    assertCondition(
      /\.(png|jpe?g|webp)$/i.test(cleanName),
      'INVALID_INPUT',
      '单个补充资产仅支持 PNG / JPEG / WebP 图片'
    );
    assertCondition(
      typeof args.dataBase64 === 'string' && args.dataBase64.length > 0,
      'INVALID_INPUT',
      '读取到的文件内容为空'
    );
    const base64 = args.dataBase64.replace(/^data:[^;]+;base64,/i, '');
    const bytes = Buffer.from(base64, 'base64');
    assertCondition(bytes.length > 0, 'INVALID_INPUT', '读取到的文件内容为空');
    assertCondition(bytes.length <= 25 * 1024 * 1024, 'INVALID_INPUT', '图片超过 25MB 上限');
    const tempDir = await mkdtemp(join(tmpdir(), 'jiangxu-single-'));
    try {
      const tempFile = join(tempDir, cleanName);
      await writeFile(tempFile, bytes);
      return await this.uploadSingleAsset(sessionId, {
        filePath: tempFile,
        kind: args.kind,
        name: args.name,
        projectId: args.projectId,
        verifyListed: args.verifyListed,
        workspaceDir: args.workspaceDir
      });
    } finally {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  async exportIssueReport(
    sessionId: string,
    args: { workspaceDir?: string } = {}
  ): Promise<{
    markdownPath: string;
    jsonPath: string;
    relativeMarkdownPath: string;
    totalShots: number;
    blockingShots: number;
    warningShots: number;
    generatedAt: string;
  }> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const stored = await this.ownedState(await this.repositoryFor(workspaceRoot),workspaceRoot);
    assertCondition(stored.plan, 'INVALID_INPUT', '当前工作区尚未生成编排，请先执行“生成分镜与站位”');
    const report = buildIssueReport(stored.plan, workspaceRoot);
    const dir = join(workspaceRoot, '匠序', '问题清单');
    await mkdir(dir, { recursive: true });
    const base = `问题清单-${stored.plan.revision.slice(0, 12)}`;
    const markdownPath = join(dir, `${base}.md`);
    const jsonPath = join(dir, `${base}.json`);
    await writeFile(markdownPath, report.markdown, 'utf8');
    await writeFile(jsonPath, JSON.stringify(report.data, null, 2), 'utf8');
    return {
      markdownPath,
      jsonPath,
      relativeMarkdownPath: `匠序/问题清单/${base}.md`,
      totalShots: report.data.summary.totalShots,
      blockingShots: report.data.summary.blockingShots,
      warningShots: report.data.summary.warningShots,
      generatedAt: report.generatedAt
    };
  }

  // Read-only methods used by Agent tools
  async readShots(
    sessionId: string,
    args: { offset?: number; limit?: number; shotIds?: string[]; workspaceDir?: string }
  ): Promise<{ revision: string; total: number; offset: number; rows: Array<Pick<ShotPlan, 'id' | 'episode' | 'segmentNo' | 'source' | 'direction' | 'prefix' | 'issues' | 'duration'>> }> {
    const workspaceRoot = await this.resolveWorkspaceRoot(sessionId, args.workspaceDir);
    const stored = await this.ownedState(await this.repositoryFor(workspaceRoot),workspaceRoot);
    assertCondition(stored.plan, 'INVALID_INPUT', '当前工作区尚未生成编排，请先执行 jiangxu_plan');
    const offset = Math.max(0, args.offset ?? 0);
    const limit = Math.max(1, Math.min(10, args.limit ?? 8));
    const ids = args.shotIds && new Set(args.shotIds);
    const rows = ids ? stored.plan.shots.filter((s) => ids.has(s.id)) : stored.plan.shots;
    assertCondition(!ids || (ids.size > 0 && rows.length === ids.size), 'INVALID_INPUT', '指定的精修镜头不存在，请读取最新稿');
    return {
      revision: stored.plan.revision,
      total: rows.length,
      offset,
      rows: rows.slice(offset, offset + limit).map((s) => ({
        id: s.id,
        duration: s.duration,
        episode: s.episode,
        segmentNo: s.segmentNo,
        source: s.source,
        direction: s.direction,
        prefix: s.prefix,
        issues: s.issues
      }))
    };
  }

  async directShots(
    sessionId: string,
    args: { revision: string; rows: Array<{ id: string; direction: string }>; workspaceDir?: string }
  ): Promise<{ revision: string; saved: string[] }> {
    const plan = await this.saveEdits(sessionId, args, args.rows, true);
    return { revision: plan.revision, saved: args.rows.map((r) => r.id) };
  }
}
