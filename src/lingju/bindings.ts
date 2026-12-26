import type { LingjuClient } from './client.ts';
import { lingmengBindType } from '../core/model-resolver.ts';
import { JiangxuError } from '../shared/errors.ts';

export interface BindingResult {
  ready: boolean;
  pendingUrls: string[];
  failedUrl?: string;
}

/**
 * Ensures all reference images required by Lingmeng multi-reference video models
 * (lingmeng-mv-*) are bound to the project's Lingmeng asset library in Active state.
 */
export class LingmengBindingManager {
  private readonly client: LingjuClient;
  private readonly pollIntervalMs: number;
  private readonly maxWaitMs: number;

  constructor(client: LingjuClient, opts: { pollIntervalMs?: number; maxWaitMs?: number } = {}) {
    this.client = client;
    this.pollIntervalMs = opts.pollIntervalMs ?? 1500;
    this.maxWaitMs = opts.maxWaitMs ?? 45_000;
  }

  async ensureBound(
    modelCode: string,
    projectId: number,
    referenceUrls: string[],
    onProgress?: (msg: string) => void
  ): Promise<BindingResult> {
    if (!/^lingmeng-(?:v-)?mv-/i.test(modelCode) || referenceUrls.length === 0) {
      return { ready: true, pendingUrls: [] };
    }
    const bindType = lingmengBindType(modelCode);
    const pending = new Set<string>();
    const deadline = Date.now() + this.maxWaitMs;

    for (const url of referenceUrls) {
      const status = await this.client.getAssetBindStatus('image', projectId, bindType, url);
      if (status.status === 'Active') continue;
      if (status.status === 'Failed') {
        return { ready: false, pendingUrls: [...pending], failedUrl: url };
      }
      if (status.status !== 'Processing') {
        onProgress?.(`为灵梦模型绑定参考图：${url.split('/').pop() ?? url}`);
        await this.client.updateAssetBind('image', projectId, bindType, url);
      }
      pending.add(url);
    }

    if (pending.size === 0) {
      return { ready: true, pendingUrls: [] };
    }

    while (Date.now() < deadline) {
      let remaining = 0;
      for (const url of [...pending]) {
        const status = await this.client.getAssetBindStatus('image', projectId, bindType, url);
        if (status.status === 'Active') {
          pending.delete(url);
        } else if (status.status === 'Failed') {
          return { ready: false, pendingUrls: [...pending], failedUrl: url };
        } else {
          remaining++;
        }
      }
      if (remaining === 0) {
        return { ready: true, pendingUrls: [] };
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }

    throw new JiangxuError(
      'ASSET_BINDING_PENDING',
      `灵梦资产库绑定仍在处理中（剩余 ${pending.size} 张），请稍后继续`,
      { pendingUrls: [...pending], bindType }
    );
  }
}
