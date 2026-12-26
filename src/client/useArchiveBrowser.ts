import * as React from 'react';
import type { ShelfEntry, ShelfPage, ShelfQuery } from '../shared/archive.ts';
import type { StudioViewSnapshot } from '../shared/types.ts';
import type { Page } from './Director.tsx';
import type { Translate } from './translations.ts';
import { pageAfterArchiveOpen } from './studio-machine.ts';

type Call = (payload: { action: string; args?: Record<string, unknown> }, signal?: AbortSignal) => Promise<unknown>;
type Invoke = (action: string, args?: Record<string, unknown>) => Promise<unknown>;

export interface UseArchiveBrowserOptions {
  call: Call;
  invoke: Invoke;
  view: StudioViewSnapshot | null;
  lang: 'zh' | 'en';
  t: Translate;
  busy: boolean;
  dirty: boolean;
  configChanged: boolean;
  refresh: (targetPath?: string) => Promise<StudioViewSnapshot | undefined>;
  setScript: React.Dispatch<React.SetStateAction<string>>;
  go: (target: Page) => void;
  runAction: (task: Promise<unknown>) => void;
  setPage: React.Dispatch<React.SetStateAction<Page>>;
  setMessage: React.Dispatch<React.SetStateAction<string>>;
  panelRef: React.RefObject<HTMLDivElement>;
}

/**
 * Script and snapshot library page: request channel, folder switch and
 * opening a saved project. Opening is read-only until the user confirms a
 * different workspace, and never uploads or generates anything.
 */
export function useArchiveBrowser({
  call,
  invoke,
  view,
  lang,
  t,
  busy,
  dirty,
  configChanged,
  refresh,
  setScript,
  go,
  runAction,
  setPage,
  setMessage,
  panelRef
}: UseArchiveBrowserOptions) {
  const [openingEntry, setOpeningEntry] = React.useState(false);
  const shelfRequest = React.useCallback(
    async (args: ShelfQuery, signal?: AbortSignal): Promise<ShelfPage> =>
      (await call({ action: 'archive', args: { ...args } }, signal)) as ShelfPage,
    [call]
  );

  const archiveKey = JSON.stringify([
    view?.workspaceRoot,
    view?.plan?.revision,
    view?.connection.accountKey,
    view?.connection.server,
    view?.connection.status,
    view?.scripts
  ]);

  const setup = (file: string) => {
    if (view?.scripts.includes(file)) setScript(file);
    go('setup');
  };

  const pick = () =>
    runAction(
      (async () => {
        if (
          configChanged &&
          !window.confirm(
            lang === 'zh'
              ? '更换目录会放弃尚未应用的编排设置，继续吗？'
              : 'Discard unapplied settings and open a folder?'
          )
        )
          return;
        const picked = (await invoke('pick_folder')) as { path: string | null };
        if (!picked?.path) {
          setMessage('未选择目录。也可从「工程与编排」手动输入路径。');
          return;
        }
        const loaded = await refresh(picked.path);
        if (loaded) {
          setPage('archive');
          setMessage(`已载入目录 · ${loaded.scripts.length} 个可存入的剧本`);
          panelRef.current?.scrollTo(0, 0);
        }
      })()
    );

  const open = (entry: ShelfEntry) =>
    runAction(
      (async () => {
        if (dirty || busy || entry.kind !== 'current') return;
        if (
          configChanged &&
          !window.confirm(
            lang === 'zh'
              ? '打开已保存的工程会放弃尚未应用的编排设置，继续吗？'
              : 'Discard unapplied settings and open this saved project?'
          )
        )
          return;
        setOpeningEntry(true);
        try {
          const latest = await shelfRequest({ action: 'read', kind: 'current', id: entry.id });
          if (latest.entries[0]?.root !== entry.root) throw Error(t('mismatch'));
          const snapshot = await refresh(entry.root);
          if (snapshot) {
            setPage(pageAfterArchiveOpen(Boolean(snapshot.plan)));
            panelRef.current?.scrollTo(0, 0);
            setMessage(snapshot.plan?.revision === entry.revision ? '' : t('mismatch'));
          }
        } finally {
          setOpeningEntry(false);
        }
      })()
    );

  return { shelfRequest, openingEntry, archiveKey, setup, pick, open };
}
