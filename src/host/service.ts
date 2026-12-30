// Public facade of the host service. Domain modules live beside this file; all
// methods keep their original signatures so RPC, agent tools and tests share one API.
import { StudioCore, type ServiceContext } from './core.ts';
import { PlanningService } from './planning.ts';
import { ProductionService } from './production.ts';
import { AssetService } from './assets.ts';
import { ArchiveService } from './archive-service.ts';

export type { ServiceContext } from './core.ts';

type Args<F extends (...args: never[]) => unknown> = Parameters<F>;
type Result<F extends (...args: never[]) => unknown> = ReturnType<F>;

export class StudioService {
  private readonly core: StudioCore;
  private readonly planning: PlanningService;
  private readonly production: ProductionService;
  private readonly assets: AssetService;
  private readonly archiveLib: ArchiveService;

  constructor(ctx: ServiceContext) {
    this.core = new StudioCore(ctx);
    this.planning = new PlanningService(this.core);
    this.production = new ProductionService(this.core);
    this.assets = new AssetService(this.core);
    this.archiveLib = new ArchiveService(this.core);
  }

  // Infrastructure
  pickFolder(...args: Args<StudioCore['pickFolder']>): Result<StudioCore['pickFolder']> {
    return this.core.pickFolder(...args);
  }
  progress(...args: Args<StudioCore['progress']>): Result<StudioCore['progress']> {
    return this.core.progress(...args);
  }
  recordError(...args: Args<StudioCore['recordError']>): Result<StudioCore['recordError']> {
    return this.core.recordError(...args);
  }

  // Workspace, planning and manual edits
  getView(...args: Args<PlanningService['getView']>): Result<PlanningService['getView']> {
    return this.planning.getView(...args);
  }
  getHome(...args: Args<PlanningService['getHome']>): Result<PlanningService['getHome']> {
    return this.planning.getHome(...args);
  }
  ensureOutputDir(...args: Args<PlanningService['ensureOutputDir']>): Result<PlanningService['ensureOutputDir']> {
    return this.planning.ensureOutputDir(...args);
  }
  listProjects(...args: Args<PlanningService['listProjects']>): Result<PlanningService['listProjects']> {
    return this.planning.listProjects(...args);
  }
  refreshModels(...args: Args<PlanningService['refreshModels']>): Result<PlanningService['refreshModels']> {
    return this.planning.refreshModels(...args);
  }
  selectProject(...args: Args<PlanningService['selectProject']>): Result<PlanningService['selectProject']> {
    return this.planning.selectProject(...args);
  }
  refreshAssets(...args: Args<PlanningService['refreshAssets']>): Result<PlanningService['refreshAssets']> {
    return this.planning.refreshAssets(...args);
  }
  buildPlan(...args: Args<PlanningService['buildPlan']>): Result<PlanningService['buildPlan']> {
    return this.planning.buildPlan(...args);
  }
  bindReference(...args: Args<PlanningService['bindReference']>): Result<PlanningService['bindReference']> {
    return this.planning.bindReference(...args);
  }
  autoFillBlocked(...args: Args<PlanningService['autoFillBlocked']>): Result<PlanningService['autoFillBlocked']> {
    return this.planning.autoFillBlocked(...args);
  }
  addExtraReference(...args: Args<PlanningService['addExtraReference']>): Result<PlanningService['addExtraReference']> {
    return this.planning.addExtraReference(...args);
  }
  removeExtraReference(
    ...args: Args<PlanningService['removeExtraReference']>
  ): Result<PlanningService['removeExtraReference']> {
    return this.planning.removeExtraReference(...args);
  }
  updateDirection(...args: Args<PlanningService['updateDirection']>): Result<PlanningService['updateDirection']> {
    return this.planning.updateDirection(...args);
  }
  readShots(...args: Args<PlanningService['readShots']>): Result<PlanningService['readShots']> {
    return this.planning.readShots(...args);
  }
  directShots(...args: Args<PlanningService['directShots']>): Result<PlanningService['directShots']> {
    return this.planning.directShots(...args);
  }
  exportIssueReport(...args: Args<PlanningService['exportIssueReport']>): Result<PlanningService['exportIssueReport']> {
    return this.planning.exportIssueReport(...args);
  }
  setBlockingPlate(...args: Args<PlanningService['setBlockingPlate']>): Result<PlanningService['setBlockingPlate']> {
    return this.planning.setBlockingPlate(...args);
  }
  queuePreview(...args: Args<PlanningService['queuePreview']>): Result<PlanningService['queuePreview']> {
    return this.planning.queuePreview(...args);
  }

  // Quoting, submission and receipts
  quoteBatch(...args: Args<ProductionService['quoteBatch']>): Result<ProductionService['quoteBatch']> {
    return this.production.quoteBatch(...args);
  }
  submitBatch(...args: Args<ProductionService['submitBatch']>): Result<ProductionService['submitBatch']> {
    return this.production.submitBatch(...args);
  }
  syncJobs(...args: Args<ProductionService['syncJobs']>): Result<ProductionService['syncJobs']> {
    return this.production.syncJobs(...args);
  }
  syncReport(...args: Args<ProductionService['syncReport']>): Result<ProductionService['syncReport']> {
    return this.production.syncReport(...args);
  }
  ensureSnippet(...args: Args<ProductionService['ensureSnippet']>): Result<ProductionService['ensureSnippet']> {
    return this.production.ensureSnippet(...args);
  }
  downloadVideos(...args: Args<ProductionService['downloadVideos']>): Result<ProductionService['downloadVideos']> {
    return this.production.downloadVideos(...args);
  }
  appendAutoLog(...args: Args<ProductionService['appendAutoLog']>): Result<ProductionService['appendAutoLog']> {
    return this.production.appendAutoLog(...args);
  }
  readAutoLog(...args: Args<ProductionService['readAutoLog']>): Result<ProductionService['readAutoLog']> {
    return this.production.readAutoLog(...args);
  }

  // Assets
  inspectAssets(...args: Args<AssetService['inspectAssets']>): Result<AssetService['inspectAssets']> {
    return this.assets.inspectAssets(...args);
  }
  previewLocalImage(...args: Args<AssetService['previewLocalImage']>): Result<AssetService['previewLocalImage']> {
    return this.assets.previewLocalImage(...args);
  }
  previewAssetNaming(...args: Args<AssetService['previewAssetNaming']>): Result<AssetService['previewAssetNaming']> {
    return this.assets.previewAssetNaming(...args);
  }
  assetUploadProgress(...args: Args<AssetService['assetUploadProgress']>): Result<AssetService['assetUploadProgress']> {
    return this.assets.assetUploadProgress(...args);
  }
  clearCloudProject(...args: Args<AssetService['clearCloudProject']>): Result<AssetService['clearCloudProject']> {
    return this.assets.clearCloudProject(...args);
  }
  renameAndUploadAssets(
    ...args: Args<AssetService['renameAndUploadAssets']>
  ): Result<AssetService['renameAndUploadAssets']> {
    return this.assets.renameAndUploadAssets(...args);
  }
  uploadAssetFolder(...args: Args<AssetService['uploadAssetFolder']>): Result<AssetService['uploadAssetFolder']> {
    return this.assets.uploadAssetFolder(...args);
  }
  uploadSingleAsset(...args: Args<AssetService['uploadSingleAsset']>): Result<AssetService['uploadSingleAsset']> {
    return this.assets.uploadSingleAsset(...args);
  }
  uploadSingleAssetData(
    ...args: Args<AssetService['uploadSingleAssetData']>
  ): Result<AssetService['uploadSingleAssetData']> {
    return this.assets.uploadSingleAssetData(...args);
  }

  // Local archive
  archive(...args: Args<ArchiveService['archive']>): Result<ArchiveService['archive']> {
    return this.archiveLib.archive(...args);
  }
}
