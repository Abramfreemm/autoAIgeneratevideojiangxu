import type { Page } from './Director.tsx';

/**
 * Explicit panel state machine.
 *
 * The studio panel is a small finite-state UI: one visible page at a time and
 * a few global gates (unsaved edits, a held price quote, a pending plan
 * preview). Every page change in StudioPanel must go through one of the
 * functions in this file so the guards stay in one place and stay testable.
 *
 * Events:
 *  - navigatePanel: user clicks a page (header / buttons).
 *  - pageAfterSnapshot: a workspace snapshot arrived (load or refresh).
 *  - pageAfterPlanAdopted: the user adopted a new plan.
 *  - pageAfterQuote: a quote was just obtained.
 *  - pageAfterSubmit: a batch was submitted.
 *  - pageAfterArchiveOpen: a saved project was opened from the archive.
 */

export const PANEL_PAGES: readonly Page[] = ['archive', 'setup', 'library', 'board', 'production', 'delivery'];

export type PanelEffect = 'open-edit' | 'clear-preview' | 'clear-quote' | 'clear-proposal' | 'scroll-top';

export type PanelNotice = 'dirty' | 'quoteStale';

export interface PanelNavigationState {
  page: Page;
  /** Unsaved manual edits or form edits. Leaving the board is refused. */
  dirty: boolean;
  /** A price quote is held for the current plan revision. */
  hasQuote: boolean;
  /** A previewed plan differs from the saved plan. */
  hasProposal: boolean;
}

export interface PanelNavigationResult {
  page: Page;
  effects: PanelEffect[];
  notice?: PanelNotice;
}

/**
 * Transition for a user-initiated page change.
 *
 * Guards, in order:
 *  1. While dirty, only the board may be shown; the edit box opens and a
 *     "save or discard" notice is raised.
 *  2. Leaving the current page aborts an open image preview.
 *  3. Navigating away from a page with a held quote discards the quote and
 *     warns that the quote is stale.
 *  4. Any target except setup discards a pending plan preview.
 *  5. The viewport scrolls to the top.
 */
export function navigatePanel(state: PanelNavigationState, target: Page): PanelNavigationResult {
  if (state.dirty && target !== 'board') {
    return { page: state.page, effects: ['open-edit'], notice: 'dirty' };
  }
  const effects: PanelEffect[] = [];
  let notice: PanelNotice | undefined;
  if (target !== state.page) effects.push('clear-preview');
  if (state.hasQuote && target !== state.page) {
    effects.push('clear-quote');
    notice = 'quoteStale';
  }
  if (target !== 'setup' && state.hasProposal) effects.push('clear-proposal');
  effects.push('scroll-top');
  return { page: target, effects, ...(notice ? { notice } : {}) };
}

/**
 * Page chosen after a workspace snapshot arrives.
 *
 * - A different workspace opens its board when it has shots, otherwise setup.
 * - Without shots, setup is shown; the archive page is kept only when the
 *   workspace did not change (browsing the archive must not be interrupted).
 * - Otherwise the current page stays as it is.
 */
export function pageAfterSnapshot(current: Page, planShots: number, changed: boolean): Page {
  if (planShots > 0) return changed ? 'board' : current;
  return !changed && current === 'archive' ? 'archive' : 'setup';
}

/** After adopting a new plan the board is always the next page. */
export function pageAfterPlanAdopted(): Page {
  return 'board';
}

/** After a quote was computed the production page shows the confirmation card. */
export function pageAfterQuote(): Page {
  return 'production';
}

/** After submission, go to delivery only when at least one job was accepted. */
export function pageAfterSubmit(current: Page, submitted: number): Page {
  return submitted > 0 ? 'delivery' : current;
}

/** Opening a saved workspace from the archive lands on its board when it has a plan. */
export function pageAfterArchiveOpen(hasPlan: boolean): Page {
  return hasPlan ? 'board' : 'setup';
}
