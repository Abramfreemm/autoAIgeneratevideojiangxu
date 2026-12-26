/* @jsxRuntime classic */
import * as React from 'react';
import type { Page } from './Director.tsx';
import type { Translate } from './translations.ts';

const h = React.createElement;

export interface PanelNoticesProps {
  t: Translate;
  review: boolean;
  page: Page;
  message: string;
  error: string;
  imagePending: boolean;
  historical: boolean;
  configChanged: boolean;
  hasPlan: boolean;
  go: (target: Page) => void;
  action: (text: string, fn: () => void, disabled?: boolean) => React.ReactElement;
}

/** Global status lines shown above the pages: loading, message, error and stale-state warnings. */
export function PanelNotices({
  t,
  review,
  page,
  message,
  error,
  imagePending,
  historical,
  configChanged,
  hasPlan,
  go,
  action
}: PanelNoticesProps) {
  return h(
    React.Fragment,
    null,
    imagePending && h('div', { role: 'status', className: 'jx-loading' }, h('span', null, t('imageLoading'))),
    !review && message && h('div', { role: 'status', className: 'jx-note' }, message),
    error && h('div', { role: 'alert', className: 'jx-note jx-warn' }, error),
    !review &&
      historical &&
      page !== 'setup' &&
      page !== 'archive' &&
      h(
        'div',
        { className: 'jx-row jx-note' },
        t('oldCatalog'),
        action(t('setup'), () => go('setup'))
      ),
    !review &&
      configChanged &&
      page !== 'setup' &&
      page !== 'archive' &&
      h(
        'div',
        { className: 'jx-row jx-note' },
        t('configDirty'),
        action(t('setup'), () => go('setup'))
      ),
    !hasPlan &&
      (page === 'board' || page === 'production') &&
      h(
        'div',
        { className: 'jx-card jx-empty' },
        h('strong', null, t('noPlan')),
        t('setupFirst'),
        action(t('setup'), () => go('setup'))
      )
  );
}
