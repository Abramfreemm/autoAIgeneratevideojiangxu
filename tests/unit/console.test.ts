import assert from 'node:assert/strict';
import test from 'node:test';
import type { ShotPlan, ResolvedReference, CatalogAsset } from '../../src/shared/types.ts';
import { clock, shotStrip, monitorIndex, takeSummary } from '../../src/client/director-model.ts';
import { storedQueue, queueStorageKey } from '../../src/core/production-queue.ts';
import { directionDraft, productionState } from '../../src/client/production.ts';
import type { VideoJobRecord } from '../../src/shared/types.ts';

test('镜头索引和监看共用状态：可重选不抹掉失败，待核对优先于运行', () => {
  const r = { ...row('1-2'), modelCode: 'fixture', lineage: 'v1', segmentNo: 1 };
  const job = { shotId: r.id, status: 'failed', lineage: 'v1', episode: 1, segmentNo: 1 } as VideoJobRecord;
  const state = productionState([r], [job]);
  assert.equal(state.statusOf(r), 'failed');
  assert.ok(state.eligible.has(r.id));
  const pending = productionState([r], [{ ...job, status: 'submission_unknown' }]);
  assert.equal(pending.statusOf(r), 'unknown');
  assert.equal(pending.eligible.has(r.id), false);
  assert.equal(productionState([r], [{ ...job, status: 'succeeded', lineage: 'v0' }]).statusOf(r), 'ready');
});
import { registerStudioTools } from '../../src/host/tools.ts';
import { JIANGXU_ENDPOINT } from '../../src/host/rpc.ts';
import { name } from '../../src/host/index.ts';
import type { ProjectPlan } from '../../src/shared/types.ts';
import type { StudioService } from '../../src/host/service.ts';

const row = (id: string) =>
  ({
    id,
    source: '',
    episode: Number(id.split('-')[0]),
    duration: 45,
    place: '外屋',
    references: [],
    issues: []
  }) as unknown as ShotPlan;
const role = {
  kind: 'character',
  slotKey: '人物·甲',
  name: '甲',
  confidence: 'exact',
  refKey: '甲',
  localPath: '甲.png',
  choices: []
} as unknown as ResolvedReference;
const place = {
  kind: 'scene',
  slotKey: '场景·外屋',
  name: '外屋',
  confidence: 'missing',
  refKey: '',
  choices: []
} as unknown as ResolvedReference;
const candidate = { kind: 'scene', label: '1-1外屋 日内', refKey: '外屋', localPath: '外屋.png' } as CatalogAsset;
test('素材监看以实绑为先，优先正式场景，不重排参考图，也不修改原稿', () => {
  const r = row('1-1.1');
  r.references = [role, place];
  const before = JSON.stringify(r);
  const strip = shotStrip(r, [candidate]);
  assert.equal(strip[1]!.image, candidate);
  assert.equal(strip[1]!.bound, false);
  assert.equal(monitorIndex(strip), 0);
  assert.equal(JSON.stringify(r), before);
  r.references[1] = { ...place, refKey: 'scene', localPath: '屋.png', confidence: 'manual' };
  const bound = shotStrip(r, [candidate]);
  assert.equal(monitorIndex(bound), 1);
  assert.deepEqual(
    bound.map((s) => s.ref.refKey),
    ['甲', 'scene']
  );
});
test('空镜、待尾帧、站位白模与缺图不自动替代', () => {
  assert.equal(monitorIndex([]), 0);
  const r = row('1-1');
  r.references = [
    { ...place, locked: true, kind: 'tail_frame' },
    { ...role, confidence: 'missing', refKey: '', localPath: undefined }
  ];
  assert.equal(
    shotStrip(r, [candidate]).every((i) => !i.image),
    true
  );
});
test('本集条保留全表原下标，区分阻塞、待尾帧以及完成，并支持小时显示', () => {
  const rows = ['1-1', '2-1.1', '2-1.2', '2-1.3', '3-1'].map(row);
  rows[2]!.issues = [{ code: 'WAITING_TAIL_FRAME', message: '', severity: 'error' }];
  rows[3]!.issues = [...rows[2]!.issues, { code: 'MISSING_ASSET', severity: 'error', message: '' }];
  const result = takeSummary(rows, 2, new Set(['2-1.1']));
  assert.deepEqual(
    result.map((r) => [r.index, r.tone]),
    [
      [1, 'done'],
      [2, 'wait'],
      [3, 'blocked']
    ]
  );
  assert.deepEqual(takeSummary(rows, -1, new Set()), []);
  assert.equal(clock(3661), '1:01:01');
  assert.equal(clock(45), '00:45');
});
test('品牌更新后按精确归属读取原队列，不继承授权，不覆盖新队列', () => {
  const key = queueStorageKey({ workspaceRoot: 'D:/unit', ownerScope: 'aaa', scriptName: '剧本.txt' });
  assert.match(key, /^jiangxu:production:v1:/);
  const store = new Map<string, string>();
  const reader = { getItem: (k: string) => store.get(k) ?? null };
  const old = key.replace('ia', 'i');
  store.set(old, JSON.stringify({ ids: ['1-1', '1-2', '../private'], limit: 6, run: true, authorized: true }));
  assert.deepEqual(storedQueue(reader, key), { ids: ['1-1', '1-2'], limit: 6 });
  assert.equal(store.size, 1);
  assert.deepEqual(
    storedQueue(reader, queueStorageKey({ workspaceRoot: 'D:/unit', ownerScope: 'bbb', scriptName: '剧本.txt' })).ids,
    []
  );
  store.set(key, '{"ids":[],"limit":2}');
  assert.deepEqual(storedQueue(reader, key), { ids: [], limit: 2 });
});
test('宿主、RPC、工具、精修草稿均使用统一名称，未增加付费工具', () => {
  const names = new Set<string>();
  registerStudioTools(
    {
      tools: {
        register: (d) => {
          names.add(d.name);
        }
      }
    },
    {} as StudioService
  );
  assert.equal(names.size, 12);
  assert.ok(names.has('jiangxu_archive'));
  assert.ok([...names].every((n) => n.startsWith('jiangxu_') && !/quote|submit/.test(n)));
  assert.equal(name, 'jiangxu-studio');
  assert.equal(JIANGXU_ENDPOINT, 'jiangxu.studio');
  const draft = directionDraft({ scriptName: '剧本.txt', workspaceRoot: 'D:/unit', revision: 'v1' } as ProjectPlan, [
    '1-1'
  ]);
  assert.ok(draft.includes('jiangxu_read') && draft.includes('jiangxu_direct'));
});
