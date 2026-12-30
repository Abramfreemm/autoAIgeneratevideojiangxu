import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { installDom } from '../helpers/dom.ts';
import { AssetManager } from '../../src/client/AssetManager.tsx';
import type { CatalogAsset, ProjectPlan } from '../../src/shared/types.ts';

const cloud: CatalogAsset = {
  id: 'c1',
  kind: 'character',
  source: 'cloud',
  label: '云端陆川',
  baseName: '云端陆川',
  state: '',
  sceneTags: [],
  url: 'https://example.invalid/cloud.png',
  refKey: 'cloud/c1',
  digest: 'cloud-digest'
};
const local: CatalogAsset = {
  id: 'local:l1',
  kind: 'scene',
  source: 'local',
  label: '本地雪林',
  baseName: '本地雪林',
  state: '',
  sceneTags: [],
  localPath: '场景/雪林.png',
  refKey: '场景/雪林.png',
  digest: 'local-digest'
};
const plan = {
  workspaceRoot: 'D:/tmp/demo',
  planKey: 'key',
  ownerScope: 'scope',
  assetsCatalog: [cloud, local],
  shots: []
} as unknown as ProjectPlan;

test('资产库来源是云端/本地二选一开关：默认云端，切换本地不同时显示', async (t) => {
  const dom = installDom();
  t.after(() => dom.window.close());
  const container = dom.window.document.getElementById('root')!;
  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(AssetManager, {
        plan,
        activeShot: undefined,
        disabled: false,
        canJump: false,
        lang: 'zh',
        onJump: () => undefined,
        onPreview: () => undefined,
        onExtra: () => undefined
      })
    );
  });
  const switches = [...container.querySelectorAll('.jx-lib-sources button')] as HTMLButtonElement[];
  assert.deepEqual(
    switches.map((b) => b.textContent?.replace(/\d+/g, '').trim()),
    ['云端', '本地']
  );
  assert.equal(switches[0]!.getAttribute('aria-checked'), 'true');
  const grid = () => container.querySelector('.jx-lib-grid')?.textContent ?? '';
  assert.ok(grid().includes('云端陆川'));
  assert.ok(!grid().includes('本地雪林'));

  await act(async () => {
    switches[1]!.click();
  });
  assert.equal(switches[1]!.getAttribute('aria-checked'), 'true');
  assert.equal(switches[0]!.getAttribute('aria-checked'), 'false');
  assert.ok(grid().includes('本地雪林'));
  assert.ok(!grid().includes('云端陆川'));

  // Clearing search/kind filters keeps the chosen source instead of showing both again.
  await act(async () => {
    (container.querySelector('.jx-lib-clear') as HTMLButtonElement).click();
  });
  assert.ok(grid().includes('本地雪林'));
  assert.ok(!grid().includes('云端陆川'));
  await act(async () => root.unmount());
});
