import * as React from 'react';
import type { StudioPanelProps } from './StudioPanel.tsx';
import { readImageSource, thumbKey, ThumbCache, type ImageRef } from './thumb-cache.ts';
import { labels } from './translations.ts';

export interface ThumbnailProviderProps {
  workspace: string;
  revision: string;
  visible: boolean;
  call: StudioPanelProps['call'];
  lang: 'zh' | 'en';
  children?: React.ReactNode;
}
export interface AssetThumbProps {
  asset: ImageRef & { label: string; refKey?: string };
  alt: string;
  onOpen: () => void;
  className?: string;
  monitor?: boolean;
}

const h = React.createElement;
// One observer for the entire strip and gallery; it exists only while there are subscribers.
function createWatch() {
  const listeners = new Map<Element, (near: boolean) => void>();
  let observer: IntersectionObserver | undefined;
  return (el: Element, notify: (near: boolean) => void) => {
    if (typeof IntersectionObserver === 'undefined') return; // keyboard / pointer fallback below
    observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
      },
      { rootMargin: '64px' }
    );
    listeners.set(el, notify);
    observer.observe(el);
    return () => {
      listeners.delete(el);
      observer?.unobserve(el);
      if (!listeners.size) {
        observer?.disconnect();
        observer = undefined;
      }
    };
  };
}
const Context = React.createContext<
  | (Omit<ThumbnailProviderProps, 'children'> & {
      cache: ThumbCache;
      watch: ReturnType<typeof createWatch>;
    })
  | null
>(null);

export function ThumbnailProvider({ workspace, revision, visible, call, lang, children }: ThumbnailProviderProps) {
  const cache = React.useMemo(() => new ThumbCache(), [workspace, revision, call]);
  const watch = React.useMemo(createWatch, []);
  React.useEffect(() => () => cache.clear(), [cache]);
  const value = React.useMemo(
    () => ({ workspace, revision, visible, call, lang, cache, watch }),
    [workspace, revision, visible, call, lang, cache, watch]
  );
  return h(Context.Provider, { value }, children);
}

// Keep a queue slot until the browser finishes the actual load, not just URL resolution.
function loadImage(src: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    const cleanup = () => {
      image.onload = image.onerror = null;
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      image.removeAttribute('src');
      reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      cleanup();
      reject(new Error('Image unavailable'));
    };
    image.src = src;
  });
}

async function makeThumb(src: string, signal: AbortSignal, longEdge: number): Promise<string> {
  const image = await loadImage(src, signal);
  signal.throwIfAborted();
  // Remote files stay on the browser's native image path. Never draw a CDN image to a canvas.
  if (!src.startsWith('data:')) return src;
  const scale = Math.min(1, longEdge / Math.max(image.naturalWidth, image.naturalHeight));
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('Image unavailable');
  if (scale === 1 && src.length < 128 * 1024) return src;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return src;
  let bitmap: ImageBitmap | undefined;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(image, {
        resizeWidth: canvas.width,
        resizeHeight: canvas.height,
        resizeQuality: 'high'
      }).catch(() => undefined);
    }
    signal.throwIfAborted();
    ctx.drawImage(bitmap ?? image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.84);
  } finally {
    bitmap?.close();
  }
}

export function AssetThumb({ asset, alt, onOpen, className, monitor = false }: AssetThumbProps) {
  const context = React.useContext(Context);
  const { localPath, url } = asset;
  const key = (monitor ? 'monitor:' : 'thumb:') + thumbKey(asset);
  const button = React.useRef<HTMLButtonElement>(null);
  const [near, setNear] = React.useState(false);
  const [attempt, retry] = React.useReducer((n: number) => n + 1, 0);
  const [result, setResult] = React.useState<{ key: string; cache: ThumbCache; src: string | null }>();
  const { visible, workspace, call, cache, lang, watch } = context ?? {};
  React.useEffect(() => {
    const el = button.current;
    if (!visible || !el || !watch) {
      setNear(false);
      return;
    }
    return watch(el, setNear);
  }, [visible, watch]);
  const requestOnFocus = typeof IntersectionObserver === 'undefined' ? () => setNear(true) : undefined;

  React.useEffect(() => {
    if (!visible || !near || !workspace || !call || !cache) {
      setResult(undefined);
      return;
    }
    return cache.subscribe(
      key,
      async (signal) => {
        const src = await readImageSource({ localPath, url }, workspace, call, signal);
        return makeThumb(src, signal, monitor ? 1440 : 384);
      },
      (src) => setResult({ key, cache, src })
    );
  }, [visible, near, workspace, call, cache, key, localPath, url, monitor, attempt]);

  const src = visible && near && result?.cache === cache && result?.key === key ? result.src : undefined;
  const failed = src === null;
  const i = lang === 'en' ? 1 : 0;
  const label = alt || asset.label;
  const title = `${failed ? labels.imageRetry[i] : labels.show[i]} · ${label}`;
  return h(
    'button',
    {
      type: 'button',
      ref: button,
      className: `jx-thumb${className ? ` ${className}` : ''}`,
      'aria-label': title,
      title: failed ? `${labels.broken[i]} ${title}` : title,
      'aria-busy': near && src === undefined,
      'aria-haspopup': failed ? undefined : 'dialog',
      onFocus: requestOnFocus,
      onPointerEnter: requestOnFocus,
      onClick: failed
        ? () => {
            setResult(undefined);
            retry();
          }
        : onOpen
    },
    src
      ? h('img', {
          key,
          alt: label,
          referrerPolicy: 'no-referrer',
          decoding: 'async',
          src,
          onError: () => {
            cache?.invalidate(key);
            if (cache) setResult({ key, cache, src: null });
          }
        })
      : h(
          'span',
          {
            className: failed ? 'jx-thumb-retry' : 'jx-thumb-wait',
            title: failed ? labels.imageRetry[i] : labels.imageLoading[i],
            'aria-hidden': true
          },
          failed ? '↻' : null
        )
  );
}

export const THUMB_CSS = `
.jx-root .jx-thumb { display:inline-grid; place-items:center; overflow:hidden; padding:0; min-width:0; min-height:0; flex:none; vertical-align:middle; border:1px solid var(--dsw-alias-border-l2); border-radius:6px; color:var(--dsw-alias-label-tertiary); background:var(--dsw-alias-bg-module-platform); font:inherit; cursor:zoom-in; }
.jx-root .jx-thumb:hover { border-color:var(--dsw-alias-border-selected); }
.jx-root .jx-thumb:focus-visible, .jx-preview .jx-preview-stage:focus-visible { outline:2px solid var(--dsw-alias-border-selected); outline-offset:2px; }
.jx-thumb > img { display:block; width:100%; height:100%; min-width:0; min-height:0; object-fit:contain; }
.jx-thumb-retry { color:var(--dsw-alias-state-warn-primary); font-size:1.2em; line-height:1; }
.jx-thumb:has(.jx-thumb-retry) { cursor:pointer; }
.jx-thumb-wait { width:1em; height:1em; border:2px solid var(--dsw-alias-border-l2); border-top-color:currentColor; border-radius:50%; }
@media (prefers-reduced-motion:no-preference) { .jx-thumb[aria-busy=true] .jx-thumb-wait { animation:jx-thumb-spin 1s linear infinite; } }
@keyframes jx-thumb-spin { to { transform:rotate(360deg); } }
.jx-root dialog.jx-preview { width:min(94vw,1400px); max-width:94vw; height:90vh; max-height:94vh; padding:12px; overflow:hidden; border:1px solid var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); }
.jx-root dialog.jx-preview[open] { display:flex; flex-direction:column; gap:10px; }
.jx-preview::backdrop { background:var(--dsw-alias-bg-mask-photo); }
.jx-preview .jx-preview-header { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.jx-preview-header strong { flex:1 1 120px; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.jx-preview .jx-preview-tools { display:flex; align-items:center; gap:5px; flex-wrap:wrap; }
.jx-preview-tools output { min-width:5ch; text-align:center; font-variant-numeric:tabular-nums; }
.jx-preview .jx-preview-stage { display:flex; flex:1 1 auto; overflow:auto; min-width:0; min-height:0; overscroll-behavior:contain; border-radius:6px; background:var(--dsw-alias-bg-module-platform); }
.jx-preview .jx-preview-stage > * { flex:none; margin:auto; }
.jx-preview .jx-preview-stage img { display:block; max-height:none; max-width:none; height:auto; }
.jx-preview .jx-preview-stage p { padding:12px; max-width:100%; text-align:center; }
`;
