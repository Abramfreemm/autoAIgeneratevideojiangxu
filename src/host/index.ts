// DSH Cordis context is untyped at this boundary.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { join } from 'node:path';
import { homedir } from 'node:os';
import { StudioService } from './service.ts';
import { registerStudioTools } from './tools.ts';
import { registerStudioRpc } from './rpc.ts';
import type { JiangxuConfig } from './config.ts';
import type { CredentialsServiceLike } from '../lingju/auth-bridge.ts';

export const name = 'jiangxu-studio';
export const inject = ['tools', 'workingDirectory'];

export function apply(ctx: any, config?: Partial<JiangxuConfig>): void {
  const dataDir = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'jiangxu-studio');

  // Credentials service may be mounted after this plugin's apply(); capture it
  // when Cordis provides it and also resolve lazily on each call through the
  // official dsh-judian-tool-plugin records.
  let credentialsService: CredentialsServiceLike | undefined;
  ctx.inject(['credentials'], (scope: any) => {
    credentialsService =
      (scope.get?.('credentials') as CredentialsServiceLike | undefined) ??
      (scope.credentials as CredentialsServiceLike | undefined);
    ctx.effect?.(() => () => {
      credentialsService = undefined;
    });
  });
  const credentialsProxy: CredentialsServiceLike = {
    async readRecord(key: string) {
      const creds = credentialsService ?? (ctx.get?.('credentials') as CredentialsServiceLike | undefined);
      if (!creds?.readRecord) return undefined;
      return creds.readRecord(key);
    },
    async modifyRecord(key: string, fn: (current: any) => unknown) {
      const creds = credentialsService ?? (ctx.get?.('credentials') as CredentialsServiceLike | undefined);
      if (!creds?.modifyRecord) return undefined;
      return creds.modifyRecord(key, fn);
    }
  };

  const service = new StudioService({
    dataDir,
    credentials: credentialsProxy,
    config,
    getWorkspaceDir: async (sessionId: string) => {
      const controller = ctx.get?.('sessionController') as
        | {
            resolveAgent?: (id: string) => Promise<{ agent?: { session?: unknown } } | { error?: unknown }>;
          }
        | undefined;
      if (controller?.resolveAgent) {
        try {
          const resolved = (await controller.resolveAgent(sessionId)) as { agent?: { session?: unknown } } | undefined;
          if (resolved?.agent?.session) {
            const dir = ctx.workingDirectory?.get?.(resolved.agent.session);
            if (typeof dir === 'string' && dir) return dir;
          }
        } catch {
          // Fall through to default
        }
      }
      const fallback = ctx.workingDirectory?.defaultDirectory;
      return typeof fallback === 'string' && fallback ? fallback : process.cwd();
    },
    pickFolder: async (signal?: AbortSignal) => {
      const picker = ctx.get?.('directoryPicker') as
        { capability?: () => { kind?: string; pick?: (s?: AbortSignal) => Promise<string | null> } } | undefined;
      if (!picker?.capability) return null;
      const cap = picker.capability();
      if (cap?.kind === 'native' && typeof cap.pick === 'function') {
        return await cap.pick(signal);
      }
      return null;
    }
  });

  registerStudioTools(ctx, service);

  ctx.inject(['connection', 'sessionController'], (scope: any) => {
    registerStudioRpc(scope, service);
  });
}
