import { isTrustedMediaUrl } from '../shared/media-domains.ts';
import type { StudioPanelProps } from './StudioPanel.tsx';
import type { CatalogAsset } from '../shared/types.ts';

export interface ImageRef {
  localPath?: string;
  url?: string;
  digest?: string;
}

// Only the raster formats returned by preview_local_image, never SVG or a file URL.
const localImage = /^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]/;
export function isPreviewSource(src: string): boolean {
  return localImage.test(src) || (!src.startsWith('data:') && isTrustedMediaUrl(src));
}

export async function readImageSource(
  asset: ImageRef,
  workspaceDir: string,
  call: StudioPanelProps['call'],
  signal?: AbortSignal
): Promise<string> {
  signal?.throwIfAborted();
  if (asset.localPath) {
    const result = await call(
      { action: 'preview_local_image', args: { workspaceDir, localPath: asset.localPath } },
      signal
    );
    signal?.throwIfAborted();
    if (typeof result?.dataUri === 'string' && localImage.test(result.dataUri)) return result.dataUri;
    // Do not silently replace a missing or changed local reference with a remote image.
  } else if (asset.url && isTrustedMediaUrl(asset.url)) {
    return asset.url;
  }
  throw new Error('Image unavailable');
}

// The owning provider scopes both the queue and the LRU to its workspace and revision.
export function thumbKey(asset: ImageRef): string {
  return JSON.stringify([asset.localPath ? 'local' : 'cloud', asset.localPath || asset.url, asset.digest]);
}

/**
 * Thumbnail cache scope. Binding another image or saving shot text changes the
 * plan revision but not these sources, so the cache must survive those edits;
 * only an actual asset/library change should invalidate it.
 */
export function thumbnailRevision(
  plan?: { assetsCatalog?: readonly Pick<CatalogAsset, 'source' | 'refKey' | 'digest' | 'url' | 'localPath'>[] } | null
): string {
  const entries = [...(plan?.assetsCatalog ?? [])].sort((a, b) =>
    `${a.source}|${a.refKey}`.localeCompare(`${b.source}|${b.refKey}`)
  );
  let hash = 2166136261;
  for (const a of entries) {
    const text = `${a.source}|${a.refKey}|${a.digest}|${a.url ?? ''}|${a.localPath ?? ''}\n`;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  }
  return `${entries.length}:${(hash >>> 0).toString(36)}`;
}

type Loader = (signal: AbortSignal) => Promise<string>;
type Listener = (src: string | null) => void;
interface Pending {
  load: Loader;
  listeners: Set<Listener>;
  controller: AbortController;
  started: boolean;
}

/** One provider-local queue. Unsubscribing the last consumer cancels even a queued job. */
export class ThumbCache {
  private pending = new Map<string, Pending>();
  private ready = new Map<string, string>();
  private active = 0;
  private chars = 0;
  private readonly concurrency: number;
  private readonly maxEntries: number;
  private readonly maxChars: number;

  constructor(concurrency = 3, maxEntries = 96, maxChars = 6 * 1024 * 1024) {
    this.concurrency = concurrency;
    this.maxEntries = maxEntries;
    this.maxChars = maxChars;
  }

  subscribe(key: string, load: Loader, notify: Listener): () => void {
    const hit = this.ready.get(key);
    if (hit !== undefined) {
      this.ready.delete(key);
      this.ready.set(key, hit);
      notify(hit);
      return () => {};
    }
    let job = this.pending.get(key);
    if (!job) {
      job = { load, listeners: new Set(), controller: new AbortController(), started: false };
      this.pending.set(key, job);
    }
    const listener: Listener = (src) => notify(src);
    job.listeners.add(listener);
    this.pump();
    return () => {
      job.listeners.delete(listener);
      if (!job.listeners.size && this.pending.get(key) === job) {
        this.pending.delete(key);
        job.controller.abort();
      }
    };
  }

  invalidate(key: string) {
    this.chars -= this.ready.get(key)?.length ?? 0;
    this.ready.delete(key);
  }

  clear() {
    for (const job of this.pending.values()) {
      job.listeners.clear();
      job.controller.abort();
    }
    this.pending.clear();
    this.ready.clear();
    this.chars = 0;
  }

  private pump() {
    for (const [key, job] of this.pending) {
      if (this.active >= this.concurrency) break;
      if (job.started) continue;
      job.started = true;
      this.active++;
      void this.run(key, job);
    }
  }

  private async run(key: string, job: Pending) {
    let src: string | null = null;
    try {
      src = await job.load(job.controller.signal);
    } catch {
      /* retries start a fresh job */
    }
    this.active--;
    // A cancelled request may finish after another consumer requested the same path.
    if (this.pending.get(key) === job) {
      this.pending.delete(key);
      if (src && src.length <= this.maxChars && this.maxEntries > 0) {
        this.ready.set(key, src);
        this.chars += src.length;
        while (this.ready.size > this.maxEntries || this.chars > this.maxChars) {
          this.invalidate(this.ready.keys().next().value!);
        }
      }
      for (const notify of job.listeners) notify(src);
      job.listeners.clear();
    }
    this.pump();
  }
}
