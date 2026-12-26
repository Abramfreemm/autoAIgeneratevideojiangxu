import * as React from 'react';
import { readImageSource } from './thumb-cache.ts';
import type { Translate } from './translations.ts';

type Call = (payload: { action: string; args?: Record<string, unknown> }, signal?: AbortSignal) => Promise<unknown>;

export interface UseImagePreviewOptions {
  call: Call;
  t: Translate;
  visible: boolean;
  workspaceRef: React.MutableRefObject<string>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  /** Any change of these values cancels the current preview. */
  resetKey: {
    sessionId: string;
    workspaceRoot: string | undefined;
    planRevision: string | undefined;
    page: string;
    review: boolean;
    activeShotId: string | undefined;
  };
}

export interface ImageRef {
  localPath?: string;
  url?: string;
  label: string;
  slotKey?: string;
}

/**
 * Local image preview for the current workspace. Only one request is in
 * flight; a newer request or any context change cancels the older one, and
 * late responses from a previous request are dropped.
 */
export function useImagePreview({ call, t, visible, workspaceRef, setError, resetKey }: UseImagePreviewOptions) {
  const [pending, setPending] = React.useState(false);
  const [preview, setPreview] = React.useState<{ src: string; label: string } | null>(null);
  const request = React.useRef<AbortController | null>(null);
  const { sessionId, workspaceRoot, planRevision, page, review, activeShotId } = resetKey;

  React.useEffect(() => {
    setPreview(null);
    setPending(false);
    return () => {
      request.current?.abort();
    };
  }, [sessionId, workspaceRoot, planRevision, visible, page, review, activeShotId]);

  const cancelPreview = () => {
    request.current?.abort();
    request.current = null;
    setPending(false);
    setPreview(null);
  };

  const showImage = async (ref: ImageRef) => {
    const root = workspaceRef.current;
    if (!root || !visible) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      const src = await readImageSource(ref, root, call, controller.signal);
      if (!controller.signal.aborted && request.current === controller && root === workspaceRef.current)
        setPreview({ src, label: ref.label || ref.slotKey || t('show') });
    } catch {
      if (!controller.signal.aborted) setError(t('broken'));
    } finally {
      if (request.current === controller) setPending(false);
    }
  };

  return { imagePending: pending, preview, setPreview: cancelPreview, showImage, cancelPreview };
}
