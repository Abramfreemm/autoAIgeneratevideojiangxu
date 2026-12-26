/* @jsxRuntime classic */
import * as React from 'react';
import { Mark } from './Director.tsx';
import { STUDIO_CSS } from './styles.ts';
import { DIRECTOR_CSS } from './director-styles.ts';
import type { Translate } from './translations.ts';

const h = React.createElement;

export interface PanelLoadingProps {
  t: Translate;
  error: string;
  busy: boolean;
  refresh: () => void;
  handlePickFolder: () => void;
  returnChat?: () => void;
}

/** First-load screen: loading state, retry/pick buttons and the error text. */
export function PanelLoading({ t, error, busy, refresh, handlePickFolder, returnChat }: PanelLoadingProps) {
  return h(
    'div',
    { className: 'jx-root jx-first' },
    h('style', null, STUDIO_CSS + DIRECTOR_CSS),
    h(
      'div',
      { className: 'jx-loading-art' },
      h(Mark),
      h('strong', null, 'JIANGXU'),
      h('p', { role: 'status' }, error || t('loadingStudio')),
      error &&
        h(
          'button',
          { type: 'button', className: 'jx-btn', disabled: busy, onClick: () => void refresh() },
          t('retryLoad')
        ),
      error &&
        h(
          'button',
          { type: 'button', className: 'jx-btn', disabled: busy, onClick: () => void handlePickFolder() },
          t('pickFolder')
        ),
      returnChat && h('button', { className: 'jx-btn', type: 'button', onClick: returnChat }, t('returnChat'))
    )
  );
}
