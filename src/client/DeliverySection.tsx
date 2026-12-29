/* @jsxRuntime classic */
import * as React from 'react';
import type { ProjectPlan, ShotPlan, StudioViewSnapshot } from '../shared/types.ts';
import type { Page } from './Director.tsx';
import { VideoJobs, type JobReport } from './VideoJobs.tsx';
import { productionState, selectionFor } from './production.ts';
import type { Translate } from './translations.ts';

export interface DeliverySectionProps {
  t: Translate;
  lang: 'zh' | 'en';
  action: (text: string, fn: () => void, disabled?: boolean) => React.ReactElement;
  go: (target: Page) => void;
  plan: ProjectPlan | null;
  rows: ShotPlan[];
  busy: boolean;
  dirty: boolean;
  historical: boolean;
  connected: boolean;
  pending: boolean | undefined;
  visible: boolean;
  quote: unknown;
  autoCheck: boolean;
  setAutoCheck: React.Dispatch<React.SetStateAction<boolean>>;
  autoTail: boolean;
  setAutoTail: React.Dispatch<React.SetStateAction<boolean>>;
  jobReport: JobReport | null;
  pollError: string;
  lastCheck: string;
  outputDirInput: string;
  state: ReturnType<typeof productionState>;
  view: StudioViewSnapshot;
  changeSelection: (next: Set<string>) => void;
  chooseShot: (index: number) => boolean;
  handleSync: (extract: boolean) => Promise<unknown>;
  download: (requestIds: string[]) => Promise<unknown>;
  section: (page: Page) => { className: string; hidden: boolean; 'aria-label': string };
}

const h = React.createElement;

/** Production receipts and download controls for the delivery page. */
export function DeliverySection(props: DeliverySectionProps) {
  const {
    visible,
    t,
    lang,
    action,
    go,
    plan,
    rows,
    busy,
    dirty,
    historical,
    connected,
    pending,
    quote,
    autoCheck,
    setAutoCheck,
    autoTail,
    setAutoTail,
    jobReport,
    pollError,
    lastCheck,
    outputDirInput,
    state,
    view,
    changeSelection,
    chooseShot,
    handleSync,
    download,
    section
  } = props;
  return h(
    'section',
    section('delivery'),
    !view.jobs.length &&
      h(
        'div',
        { className: 'jx-card jx-empty' },
        t('emptyJobs'),
        action(t('goBoard'), () => go('board'))
      ),
    view.jobs.length > 0
      ? h(VideoJobs, {
          jobs: view.jobs,
          rows,
          lang,
          busy,
          dirty: dirty || historical,
          t,
          retryCount: state.retry.length,
          pollState: t(
            !autoCheck
              ? 'off'
              : !pending
                ? 'idle'
                : !connected || !plan
                  ? 'offline'
                  : dirty
                    ? 'unsaved'
                    : quote
                      ? 'confirming'
                      : busy || !visible
                        ? 'paused'
                        : 'waiting'
          ),
          onRetry: () => {
            go('board');
            changeSelection(selectionFor(state.retry, 'all'));
            if (state.retry[0]) chooseShot(rows.indexOf(state.retry[0]));
          },
          onSync: handleSync,
          onReconcile: () => {
            void handleSync(false);
          },
          onDownload: download,
          outputDir: outputDirInput || '匠序/成片与尾帧',
          auto: autoCheck,
          setAuto: setAutoCheck,
          autoTail,
          setAutoTail,
          report: jobReport,
          pollError,
          lastCheck
        })
      : null
  );
}
