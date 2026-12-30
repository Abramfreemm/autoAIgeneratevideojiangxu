import { JiangxuError } from '../shared/errors.ts';
import type { StudioService } from './service.ts';
import { parseActionArgs } from './args.ts';

export const JIANGXU_ENDPOINT = 'jiangxu.studio';

const ALLOWED_ACTIONS = new Set([
  'home',
  'view',
  'archive',
  'list_projects',
  'refresh_models',
  'build_plan',
  'bind_reference',
  'auto_fill_blocked',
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
  'preview_asset_naming',
  'asset_upload_progress',
  'clear_cloud_project',
  'rename_upload_assets',
  'upload_assets_from_folder',
  'pick_folder',
  'select_project',
  'export_issue_report',
  'refresh_assets',
  'inspect_assets',
  'upload_single_asset',
  'upload_single_asset_data',
  'ensure_output_dir',
  'auto_log',
  'auto_log_read'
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
            value = await service.archive(sessionId, parseActionArgs('archive', args));
            break;
          case 'home':
            value = await service.getHome(sessionId);
            break;
          case 'view':
            value = await service.getView(sessionId, parseActionArgs('view', args).workspaceDir);
            break;
          case 'list_projects': {
            const a = parseActionArgs('list_projects', args);
            value = await service.listProjects(sessionId, a.name ?? '', a.workspaceDir);
            break;
          }
          case 'refresh_models':
            value = await service.refreshModels(sessionId, parseActionArgs('refresh_models', args).workspaceDir);
            break;
          case 'build_plan':
            value = await service.buildPlan(sessionId, parseActionArgs('build_plan', args));
            break;
          case 'bind_reference':
            value = await service.bindReference(sessionId, parseActionArgs('bind_reference', args));
            break;
          case 'auto_fill_blocked':
            value = await service.autoFillBlocked(sessionId, parseActionArgs('auto_fill_blocked', args));
            break;
          case 'add_extra_reference':
            value = await service.addExtraReference(sessionId, parseActionArgs('add_extra_reference', args));
            break;
          case 'remove_extra_reference':
            value = await service.removeExtraReference(sessionId, parseActionArgs('remove_extra_reference', args));
            break;
          case 'update_direction':
            value = await service.updateDirection(sessionId, parseActionArgs('update_direction', args));
            break;
          case 'quote_batch':
            value = await service.quoteBatch(sessionId, parseActionArgs('quote_batch', args));
            break;
          case 'submit_batch':
            value = await service.submitBatch(sessionId, parseActionArgs('submit_batch', args));
            break;
          case 'sync_jobs':
            value = await service.syncJobs(sessionId, parseActionArgs('sync_jobs', args));
            break;
          case 'sync_report':
            value = await service.syncReport(sessionId, parseActionArgs('sync_report', args), request.signal);
            break;
          case 'auto_log':
            value = await service.appendAutoLog(sessionId, parseActionArgs('auto_log', args));
            break;
          case 'auto_log_read':
            value = await service.readAutoLog(sessionId, parseActionArgs('auto_log_read', args));
            break;
          case 'download_videos':
            value = await service.downloadVideos(sessionId, parseActionArgs('download_videos', args), request.signal);
            break;
          case 'blocking_plate':
            value = await service.setBlockingPlate(sessionId, parseActionArgs('blocking_plate', args), request.signal);
            break;
          case 'ensure_snippet':
            value = await service.ensureSnippet(sessionId, parseActionArgs('ensure_snippet', args));
            break;
          case 'preview_local_image':
            value = await service.previewLocalImage(sessionId, parseActionArgs('preview_local_image', args));
            break;
          case 'preview_asset_naming':
            value = await service.previewAssetNaming(sessionId, parseActionArgs('preview_asset_naming', args));
            break;
          case 'asset_upload_progress':
            value = await service.assetUploadProgress(sessionId, parseActionArgs('asset_upload_progress', args));
            break;
          case 'clear_cloud_project':
            value = await service.clearCloudProject(sessionId, parseActionArgs('clear_cloud_project', args));
            break;
          case 'rename_upload_assets':
            value = await service.renameAndUploadAssets(sessionId, parseActionArgs('rename_upload_assets', args));
            break;
          case 'upload_assets_from_folder': {
            const a = parseActionArgs('upload_assets_from_folder', args);
            if (a.dryRun !== true && !a.expectedScanDigest) {
              throw new JiangxuError('INVALID_INPUT', '请先扫描预览当前项目的上传内容');
            }
            value = await service.uploadAssetFolder(sessionId, a);
            break;
          }
          case 'pick_folder':
            value = await service.pickFolder(sessionId, request.signal);
            break;
          case 'select_project':
            value = await service.selectProject(sessionId, parseActionArgs('select_project', args));
            break;
          case 'export_issue_report':
            value = await service.exportIssueReport(sessionId, parseActionArgs('export_issue_report', args));
            break;
          case 'inspect_assets':
            value = await service.inspectAssets(sessionId, parseActionArgs('inspect_assets', args), request.signal);
            break;
          case 'refresh_assets':
            value = await service.refreshAssets(sessionId, parseActionArgs('refresh_assets', args));
            break;
          case 'upload_single_asset':
            value = await service.uploadSingleAsset(sessionId, parseActionArgs('upload_single_asset', args));
            break;
          case 'upload_single_asset_data':
            value = await service.uploadSingleAssetData(sessionId, parseActionArgs('upload_single_asset_data', args));
            break;
          case 'ensure_output_dir':
            value = await service.ensureOutputDir(sessionId, parseActionArgs('ensure_output_dir', args));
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
