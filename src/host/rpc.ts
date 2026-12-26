import { JiangxuError } from '../shared/errors.ts';
import type { StudioService } from './service.ts';

export const JIANGXU_ENDPOINT = 'jiangxu.studio';

const ALLOWED_ACTIONS = new Set([
  'view',
  'archive',
  'list_projects',
  'refresh_models',
  'build_plan',
  'bind_reference',
  'add_extra_reference',
  'remove_extra_reference',
  'update_direction',
  'quote_batch',
  'submit_batch',
  'sync_jobs',
  'sync_report',
  'download_videos',
  'blocking_plate',
  'ensure_snippet',
  'preview_local_image',
  'upload_assets_from_folder',
  'pick_folder',
  'select_project',
  'export_issue_report',
  'refresh_assets',
  'inspect_assets',
  'upload_single_asset',
  'upload_single_asset_data',
  'ensure_output_dir'
]);

export interface ConnectionFetchRegistry {
  connection: {
    fetch: {
      register(handler: {
        path: string;
        methods: string[];
        requestBody: string;
        fetch: (request: Request) => Promise<Response>;
      }): void;
    };
  };
  sessionController: {
    resolveAgent(sessionId: string): Promise<{ agent: { session: { header: { id: string } } } } | { error: Error }>;
  };
}

export function registerStudioRpc(ctx: ConnectionFetchRegistry, service: StudioService): void {
  ctx.connection.fetch.register({
    path: `/api/${JIANGXU_ENDPOINT}`,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request: Request): Promise<Response> {
      const contentType = request.headers.get('content-type') || '';
      if (!/^application\/json(?:;|$)/i.test(contentType)) {
        return new Response(null, { status: 415 });
      }
      let msg: Record<string, unknown> | null = null;
      try {
        msg = (await request.json()) as Record<string, unknown>;
      } catch {
        return new Response(null, { status: 400 });
      }
      if (!msg || msg.type !== 'client-request' || msg.method !== JIANGXU_ENDPOINT || typeof msg.rpcId !== 'string') {
        return new Response(null, { status: 400 });
      }
      const rpcId = msg.rpcId;
      let actionName = 'unknown';
      try {
        const payload = (msg.payload && typeof msg.payload === 'object' ? msg.payload : {}) as Record<string, unknown>;
        const sessionId = payload.sessionId;
        const action = payload.action;
        actionName = typeof action === 'string' ? action : 'unknown';
        const args = (payload.args && typeof payload.args === 'object' ? payload.args : {}) as Record<string, unknown>;
        if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 256) {
          throw new JiangxuError('INVALID_INPUT', '请打开有效会话');
        }
        const resolved = await ctx.sessionController.resolveAgent(sessionId);
        if ('error' in resolved) throw resolved.error;
        if (typeof action !== 'string' || !ALLOWED_ACTIONS.has(action)) {
          throw new JiangxuError('INVALID_INPUT', `不支持的操作：${String(action)}`);
        }

        let value: unknown;
        switch (action) {
          case 'archive':
            value = await service.archive(sessionId, args as unknown as import('../shared/archive.ts').ShelfQuery);
            break;
          case 'view':
            value = await service.getView(sessionId, args.workspaceDir as string | undefined);
            break;
          case 'list_projects':
            value = await service.listProjects(
              sessionId,
              String(args.name ?? ''),
              args.workspaceDir as string | undefined
            );
            break;
          case 'refresh_models':
            value = await service.refreshModels(sessionId, args.workspaceDir as string | undefined);
            break;
          case 'build_plan':
            value = await service.buildPlan(sessionId, args as any);
            break;
          case 'bind_reference':
            value = await service.bindReference(sessionId, args as any);
            break;
          case 'add_extra_reference':
            value = await service.addExtraReference(sessionId, args as any);
            break;
          case 'remove_extra_reference':
            value = await service.removeExtraReference(sessionId, args as any);
            break;
          case 'update_direction':
            value = await service.updateDirection(sessionId, args as any);
            break;
          case 'quote_batch':
            value = await service.quoteBatch(sessionId, args as any);
            break;
          case 'submit_batch':
            value = await service.submitBatch(sessionId, args as any);
            break;
          case 'sync_jobs':
            value = await service.syncJobs(sessionId, args as any);
            break;
          case 'sync_report':
            value = await service.syncReport(sessionId, args, request.signal);
            break;
          case 'download_videos':
            value = await service.downloadVideos(sessionId, args as any, request.signal);
            break;
          case 'blocking_plate':
            value = await service.setBlockingPlate(sessionId, args as any, request.signal);
            break;
          case 'ensure_snippet':
            value = await service.ensureSnippet(sessionId, args as any);
            break;
          case 'preview_local_image':
            value = await service.previewLocalImage(sessionId, args as any);
            break;
          case 'upload_assets_from_folder':
            if (args.dryRun !== true && !args.expectedScanDigest)
              throw new JiangxuError('INVALID_INPUT', '请先扫描预览当前项目的上传内容');
            value = await service.uploadAssetFolder(sessionId, args as any);
            break;
          case 'pick_folder':
            value = await service.pickFolder(sessionId, request.signal);
            break;
          case 'select_project':
            value = await service.selectProject(sessionId, args as any);
            break;
          case 'export_issue_report':
            value = await service.exportIssueReport(sessionId, args as any);
            break;
          case 'inspect_assets':
            value = await service.inspectAssets(sessionId, args, request.signal);
            break;
          case 'refresh_assets':
            value = await service.refreshAssets(sessionId, args as any);
            break;
          case 'upload_single_asset':
            value = await service.uploadSingleAsset(sessionId, args as any);
            break;
          case 'upload_single_asset_data':
            value = await service.uploadSingleAssetData(sessionId, args as any);
            break;
          case 'ensure_output_dir':
            value = await service.ensureOutputDir(sessionId, args as any);
            break;
          default:
            throw new JiangxuError('INVALID_INPUT', '未知操作');
        }

        return Response.json({
          type: 'server-response',
          rpcId,
          result: { ok: true, value }
        });
      } catch (err) {
        await service.recordError(actionName, err);
        const code = err instanceof JiangxuError ? err.code : 'INTERNAL_ERROR';
        const message = err instanceof Error ? err.message : String(err);
        return Response.json({
          type: 'server-response',
          rpcId,
          result: {
            ok: false,
            error: {
              code,
              message,
              details: err instanceof JiangxuError ? (err.details ?? {}) : {}
            }
          }
        });
      }
    }
  });
}
