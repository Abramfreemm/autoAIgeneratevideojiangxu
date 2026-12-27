import * as React from 'react';
import { PanelLoading } from './PanelLoading.tsx';
import { StudioPanelView } from './StudioPanelView.tsx';
import { useStudioPanelModel } from './useStudioPanelModel.ts';
import type { Translate } from './translations.ts';

const h = React.createElement;

export interface StudioPanelProps {
  sessionId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped host bridge payload; callers cast the result
  call: (payload: { action: string; args?: Record<string, unknown> }, signal?: AbortSignal) => Promise<any>;
  fillDraft: (text: string) => boolean;
  t: Translate;
  visible: boolean;
  lang: 'zh' | 'en';
  globalPanel: boolean;
  returnChat?: () => void;
}

/** Composition root: all state lives in useStudioPanelModel; the view renders it. */
export function StudioPanel({
  sessionId,
  call,
  fillDraft,
  t,
  visible,
  lang,
  globalPanel,
  returnChat
}: StudioPanelProps) {
  const model = useStudioPanelModel({ sessionId, call, fillDraft, t, visible, lang, globalPanel, returnChat });
  if (!model.session.view) {
    return h(PanelLoading, {
      t,
      error: model.session.error,
      busy: model.session.busy,
      refresh: () => void model.session.refresh(),
      handlePickFolder: () => void model.session.handlePickFolder(),
      returnChat
    });
  }
  return h(StudioPanelView, { ...model, view: model.session.view });
}
