// DSH client slot context is untyped at this boundary.
/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from 'react';
import { StudioPanel, type StudioPanelProps } from './StudioPanel.tsx';
import { dictionaries, type Translate } from './translations.ts';

const PLUGIN_ID = 'dsh-jiangxu-studio';
const ENDPOINT = 'jiangxu.studio';
const h = React.createElement;
function StudioIcon({ size = 20 }: { size?: number }) {
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true
    },
    h('path', { d: 'm4 11 16-4-1-4L3 7l1 4Zm0 0h16v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8Zm4-5 2 4m4-6 2 4' }),
    h('path', { d: 'm10 14 5 2.1-5 2.1z', fill: 'currentColor', strokeWidth: 0.6 })
  );
}

interface SessionList {
  ids: string[];
  byId: Record<string, { origin?: string; retainedBy?: { mainView?: number } }>;
}
export function activeConversation(sessions: SessionList): string | undefined {
  // A global main panel has no sessionId. Only the real main-view reference is authoritative.
  const selected = sessions.ids.filter((id) => {
    const row = sessions.byId[id];
    return row && row.origin !== 'subagent' && (row.retainedBy?.mainView ?? 0) > 0;
  });
  return selected.length === 1 ? selected[0] : undefined;
}

export const inject = ['slots', 'layout', 'sidebarRightTabs', 'connection', 'sessions', 'conversation', 'locale'];
export function apply(ctx: any): void {
  ctx.effect(() => ctx.locale.register(PLUGIN_ID, dictionaries));
  const t: Translate = ctx.locale.bind(PLUGIN_ID);
  const propsFor = (sessionId: string, globalPanel: boolean): Omit<StudioPanelProps, 'visible'> => ({
    sessionId,
    t,
    lang: ctx.locale.getLocale().active === 'en' ? 'en' : 'zh',
    globalPanel,
    returnChat: globalPanel ? () => ctx.layout.selectPanel(null) : undefined,
    fillDraft(text) {
      const binding = ctx.sessions.binding(sessionId);
      if (!binding) return false;
      const inputs = ctx.conversation.input;
      const input = inputs.for(binding.ctx);
      const current = input.state.getSnapshot();
      if (current.phase !== 'plain' || current.attachmentIds.length || current.occurrences?.length) return false;
      if (
        current.draft !== text &&
        (current.draft ||
          inputs.requestDraftInitialization(binding, { prompt: text, whenDraftExists: 'keep' }) !== 'applied')
      )
        return false;
      if (globalPanel) ctx.layout.selectPanel(null);
      input.focus();
      return true;
    },
    async call(payload, signal) {
      const result = await ctx.connection.rpc.call('/api', ENDPOINT, { sessionId, ...payload }, signal);
      if (!result.ok) throw new Error(result.error?.message || '匠序请求失败');
      return result.value;
    }
  });
  function Main({ useSessions }: { useSessions: (selector: typeof activeConversation) => string | undefined }) {
    const id = useSessions(activeConversation);
    const panelProps = React.useMemo(() => (id ? propsFor(id, true) : undefined), [id]);
    return h(
      'div',
      {
        style: {
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          minHeight: 0,
          boxSizing: 'border-box',
          paddingTop: 'var(--dsh-frame-top-clearance, 0px)',
          color: 'var(--dsw-alias-label-primary)',
          background: 'var(--dsw-alias-bg-base)'
        }
      },
      panelProps
        ? h(StudioPanel, { ...panelProps, key: id, visible: true })
        : h(
            'section',
            { style: { margin: 'auto', padding: 24, textAlign: 'center' } },
            h(StudioIcon, { size: 36 }),
            h('h2', null, t('title')),
            h('p', null, t('openChat')),
            h(
              'button',
              {
                type: 'button',
                onClick: () => ctx.layout.selectPanel(null),
                style: {
                  background: 'var(--dsw-alias-button-primary-fill)',
                  color: 'var(--dsw-alias-label-primary-inverted)',
                  borderRadius: 8,
                  border: 0,
                  padding: '8px 16px',
                  cursor: 'pointer'
                }
              },
              t('returnChat')
            )
          )
    );
  }
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PLUGIN_ID }, Main));
  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: PLUGIN_ID,
        order: 37,
        label: () => t('title')
      },
      StudioIcon
    )
  );
  ctx.effect(() =>
    ctx.sidebarRightTabs.register({
      id: PLUGIN_ID,
      kind: 'jiangxu-studio',
      title: () => '匠序 · 漫剧',
      keepMounted: true,
      guide: [{ id: PLUGIN_ID, order: 22, title: () => '匠序 · 漫剧', description: () => t('title'), icon: StudioIcon }]
    })
  );
  ctx.slots.inject('sidebar.right.pane.tab', () =>
    ctx.slots.register(
      { name: 'sidebar.right.pane.tab', key: PLUGIN_ID },
      function StudioTab({
        sessionId,
        useTabInfo,
        usePanelInfo
      }: {
        sessionId: string;
        useTabInfo: () => { tab: { visible: boolean } };
        usePanelInfo: (sel: (p: { activePanelId: string | null }) => boolean) => boolean;
      }) {
        const tab = useTabInfo().tab;
        const globalOpen = usePanelInfo((p) => p.activePanelId === PLUGIN_ID);
        const props = React.useMemo(() => propsFor(sessionId, false), [sessionId]);
        return h(StudioPanel, { ...props, key: sessionId, visible: tab.visible && !globalOpen });
      }
    )
  );
}
