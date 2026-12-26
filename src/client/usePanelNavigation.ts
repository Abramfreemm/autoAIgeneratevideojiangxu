import * as React from 'react';
import type { ShotPlan } from '../shared/types.ts';
import type { Page } from './Director.tsx';
import type { Translate } from './translations.ts';
import { navigatePanel } from './studio-machine.ts';

export interface UsePanelNavigationOptions {
  page: Page;
  setPage: React.Dispatch<React.SetStateAction<Page>>;
  dirty: boolean;
  hasQuote: boolean;
  hasProposal: boolean;
  busy: boolean;
  rows: ShotPlan[];
  t: Translate;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  setEditOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setDirty: React.Dispatch<React.SetStateAction<boolean>>;
  setReview: React.Dispatch<React.SetStateAction<boolean>>;
  setActiveIdx: React.Dispatch<React.SetStateAction<number>>;
  setDraftText: React.Dispatch<React.SetStateAction<string>>;
  setScope: React.Dispatch<React.SetStateAction<'shot' | 'scene' | 'episode' | 'all'>>;
  revealShot: () => void;
  cancelPreview: () => void;
  clearQuote: () => void;
  clearProposal: () => void;
  panelRef: React.RefObject<HTMLDivElement>;
}

/**
 * Page navigation, shot selection, review toggle and the unsaved marker.
 * Page changes go through the explicit panel state machine; selecting another
 * shot while dirty only opens the edit box and refuses the switch.
 */
export function usePanelNavigation({
  page,
  setPage,
  dirty,
  hasQuote,
  hasProposal,
  busy,
  rows,
  t,
  setError,
  setMessage,
  setEditOpen,
  setDirty,
  setReview,
  setActiveIdx,
  setDraftText,
  setScope,
  revealShot,
  cancelPreview,
  clearQuote,
  clearProposal,
  panelRef
}: UsePanelNavigationOptions) {
  const go = (target: Page) => {
    const nav = navigatePanel({ page, dirty, hasQuote, hasProposal }, target);
    if (nav.notice === 'dirty') setError(t('dirty'));
    for (const effect of nav.effects) {
      if (effect === 'open-edit') setEditOpen(true);
      else if (effect === 'clear-preview') cancelPreview();
      else if (effect === 'clear-quote') {
        setError(t('quoteStale'));
        clearQuote();
      } else if (effect === 'clear-proposal') clearProposal();
      else if (effect === 'scroll-top') panelRef.current?.scrollTo(0, 0);
    }
    if (nav.page !== page) setPage(nav.page);
  };

  const chooseShot = (idx: number) => {
    if (dirty) {
      setEditOpen(true);
      setError(t('switchUnsaved'));
      return false;
    }
    if (busy || idx < 0 || idx >= rows.length) return false;
    cancelPreview();
    setEditOpen(false);
    setActiveIdx(idx);
    setDraftText('');
    setScope('shot');
    revealShot();
    return true;
  };

  const markDirty = () => {
    setDirty(true);
    clearQuote();
    setDraftText('');
    setMessage('');
  };

  const toggleReview = (on: boolean) => {
    clearQuote();
    setMessage('');
    setError('');
    setReview(on);
    go('board');
  };

  return { go, chooseShot, markDirty, toggleReview };
}
