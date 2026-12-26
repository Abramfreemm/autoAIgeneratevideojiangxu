import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { officialLingjuCredentialKeys, LingjuAuthBridge } from '../../src/lingju/auth-bridge.ts';
import { StudioRepository } from '../../src/storage/repository.ts';
import { isTrustedMediaUrl, LINGJU_SERVERS } from '../../src/shared/media-domains.ts';

test('officialLingjuCredentialKeys matches installed dsh-judian-tool-plugin keys', () => {
  const prod = officialLingjuCredentialKeys(LINGJU_SERVERS.production.origin);
  assert.equal(prod.serverSelection, 'dsh-judian-tool-plugin/server-selection');
  assert.ok(prod.grant.startsWith('dsh-judian-tool-plugin/lingju-'));

  const testKeys = officialLingjuCredentialKeys(LINGJU_SERVERS.test.origin);
  assert.equal(testKeys.grant, 'dsh-aigc-platform/lingju');
});

test('LingjuAuthBridge reuses host grant records without password', async () => {
  const store = new Map<string, any>([
    [
      'dsh-judian-tool-plugin/server-selection',
      { kind: 'grant', payload: { routing: 'account-prefix-v1', server: 'test' } }
    ],
    [
      'dsh-aigc-platform/lingju',
      {
        kind: 'grant',
        payload: {
          baseUrl: LINGJU_SERVERS.test.origin,
          auth_token: 'secret-test-token',
          accountId: '42',
          accountName: 'tester',
          status: 'connected',
          protocol: 'dshagent-v1'
        }
      }
    ]
  ]);
  const bridge = new LingjuAuthBridge({
    async readRecord(k: string) {
      return store.get(k);
    }
  });
  const state = await bridge.connectionState();
  assert.equal(state.status, 'connected');
  assert.equal(state.server, 'test');
  assert.equal(state.baseUrl, LINGJU_SERVERS.test.origin);
  assert.equal(state.accountName, 'tester');

  const session = await bridge.assertSession();
  assert.equal(session.token, 'secret-test-token');
});

test('multi-CDN trusted media domains support all official Lingju hosts', () => {
  assert.equal(isTrustedMediaUrl('https://qcdn-ai.lingjudongman.com/aiVideoApi/x.png'), true);
  assert.equal(isTrustedMediaUrl('https://qcdn.818watch.com/aiVideoApi/x.png'), true);
  assert.equal(isTrustedMediaUrl('https://qsmcdn.919watch.com/scriptMatchApi/x.jpg'), true);
  assert.equal(isTrustedMediaUrl('https://evil.example.com/x.png'), false);
  assert.equal(isTrustedMediaUrl('http://qcdn-ai.lingjudongman.com/x.png'), false);
});

test('StudioRepository persists state and jobs atomically', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jiangxu-repo-'));
  try {
    const repo = new StudioRepository(dir);
    await repo.ensureLoaded();
    await repo.saveWorkspaceState({
      options: { script: '剧本.txt', mode: 'workbench', templateId: 'realistic-cn-vertical' },
      plan: null
    });
    const loaded = await repo.readWorkspaceState();
    assert.equal(loaded.options.script, '剧本.txt');
    assert.equal(loaded.schemaVersion, 1);

    await repo.upsertJob({
      requestId: 'req-1',
      ownerScope: 'owner-1',
      projectId: 9594,
      snippetId: 100,
      snippetName: '匠序自动制作-owner-1',
      shotId: '1-1',
      episode: 1,
      segmentNo: 1,
      scene: '1-1',
      lineage: 'lin-1',
      fingerprint: 'fp-1',
      modelCode: 'happywan-mv',
      duration: 30,
      prompt: 'p',
      referenceUrls: [],
      status: 'pending',
      costPoints: 72,
      createdAt: 1000,
      updatedAt: 1000
    });
    assert.equal(repo.listJobsByOwner('owner-1').length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
