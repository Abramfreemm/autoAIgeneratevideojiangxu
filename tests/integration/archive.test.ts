import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile, rm, readdir, realpath } from 'node:fs/promises';
import { join, resolve, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { StudioService } from '../../src/host/service.ts';
import { registerStudioTools, type ToolRegistrationHost } from '../../src/host/tools.ts';
import { registerStudioRpc } from '../../src/host/rpc.ts';
import { sha256Hex } from '../../src/shared/crypto.ts';
import type { ShelfPage, ShelfQuery } from '../../src/shared/archive.ts';
import { StudioRepository } from '../../src/storage/repository.ts';
import { queryShelf } from '../../src/storage/archive.ts';
import { planRevision } from '../../src/core/plan-revision.ts';
import { runBlockingPreplan } from '../../src/blocking/index.ts';
import { buildProjectPlan } from '../../src/core/planner.ts';
import { PromptTemplateRegistry } from '../../src/core/templates.ts';
import { parseAssetLabel } from '../../src/core/asset-matcher.ts';
import type { CatalogAsset, VideoJobRecord } from '../../src/shared/types.ts';

async function fixture(t: TestContext) {
  const tmp = await realpath(tmpdir());
  const root = await mkdtemp(join(tmp, 'jx-archive-test-'));
  t.after(async () => {
    assert.equal(dirname(resolve(root)), tmp);
    assert.ok(basename(root).startsWith('jx-archive-test-'));
    assert.equal(await realpath(root), resolve(root));
    await rm(root, { recursive: true, force: true });
  });
  const dataDir = join(root, 'data');
  const script = '剧本.txt';
  const base = join(
    dataDir,
    'workspaces',
    sha256Hex(process.platform === 'win32' ? root.toLowerCase() : root).slice(0, 24)
  );
  const text = '1-1 小屋 内 日\n人物：青禾\n△ 青禾推开窗户。\n青禾：早上好。\n';
  await writeFile(join(root, script), text);
  const service = new StudioService({
    dataDir,
    getWorkspaceDir: () => root,
    fetchImpl: async () => {
      throw Error('No network');
    }
  });
  const archive = (args: ShelfQuery) => service.archive('s', args);
  return { root, dataDir, base, service, archive, script, text, state: join(base, 'workspace-state.v1.json') };
}

test('剧本归档：RPC 与工具同源、按内容去重、原文分页、同名新稿不覆盖、拒绝越界', async (t) => {
  const { service, script, root, archive } = await fixture(t);
  const tools = new Map<string, Parameters<ToolRegistrationHost['tools']['register']>[0]>();
  registerStudioTools(
    {
      tools: {
        register: (def) => {
          tools.set(def.name, def);
        }
      }
    },
    service
  );
  const tool = (a: Record<string, unknown>) =>
    tools.get('jiangxu_archive')!.execute(a, { agent: { session: { header: { id: 's' } } } }) as Promise<ShelfPage>;
  let fetch!: (req: Request) => Promise<Response>;
  registerStudioRpc(
    {
      connection: {
        fetch: {
          register: (r) => {
            fetch = r.fetch;
          }
        }
      },
      sessionController: { resolveAgent: async (id) => ({ agent: { session: { header: { id } } } }) }
    },
    service
  );
  const rpc = async (args: ShelfQuery) =>
    (
      await (
        await fetch(
          new Request('https://example.invalid/api/jiangxu.studio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: 'client-request',
              method: 'jiangxu.studio',
              rpcId: 'r',
              payload: { sessionId: 's', action: 'archive', args }
            })
          })
        )
      ).json()
    ).result;
  const body = Array.from({ length: 53 }, (_, i) => `台词：第 ${i} 行`).join('\n');
  await writeFile(join(root, script), body);
  const a = await tool({ action: 'store', script });
  const again = await rpc({ action: 'store', script });
  assert.deepEqual(a, again.value);
  const first = a.entries[0]!;
  assert.equal((await archive({ action: 'list', kind: 'script' })).total, 1);
  await writeFile(join(root, script), '改稿');
  await archive({ action: 'store', script });
  assert.equal((await tool({ action: 'list', query: '剧本' })).total, 2);
  const start = await tool({ action: 'read', id: first.id });
  assert.equal(start.rows?.length, 40);
  assert.equal(start.total, 53);
  assert.equal(start.more, true);
  const tail = (await rpc({ action: 'read', id: first.id, offset: 40 })).value;
  assert.equal(tail.rows.at(-1).source, '台词：第 52 行');
  assert.equal(tail.more, false);
  assert.equal((await readFile(join(root, script))).toString(), '改稿');
  await assert.rejects(archive({ action: 'store', script: '../剧本.txt' }), /根目录/);
  await assert.rejects(archive({ action: 'read', id: '../other' }), /存档编号/);
  await assert.rejects(archive({ action: 'list', offset: -1 }), /页码/);
  assert.equal((await rpc({ action: 'read', id: 'f'.repeat(64) })).ok, false);
});

test('既有版本先预览，过期提案拒绝；自动保留旧稿、原件和手工稿，预览不写磁盘', async (t) => {
  const { service, script, root, archive, state, base, text } = await fixture(t);
  const p = await service.buildPlan('s', { script });
  assert.deepEqual([p.shots[0]!.positions.青禾?.x, p.shots[0]!.positions.青禾?.y], [0, 0]);
  const before = await readFile(state);
  assert.equal((await archive({ action: 'list', kind: 'script' })).total, 1);
  const manual = await archive({ action: 'save', revision: p.revision });
  await assert.rejects(archive({ action: 'save', revision: 'old' }), /最新稿/);
  const first = await service.directShots('s', {
    revision: p.revision,
    rows: [{ id: '1-1', direction: '特写。青禾：早上好。' }]
  });
  assert.equal((await archive({ action: 'list', kind: 'snapshot' })).total, 1);
  const original = await archive({ action: 'read', id: manual.entries[0]!.id });
  assert.equal(original.rows?.[0]?.direction, p.shots[0]?.direction);
  assert.notDeepEqual(before, await readFile(state));
  const edited = await readFile(state);
  const files = await readdir(join(base, 'archive-v1'));
  const preview = await service.buildPlan('s', { script, previewOnly: true, expectedRevision: first.revision });
  assert.equal(preview.shots[0]!.direction, '特写。青禾：早上好。');
  assert.deepEqual(await readFile(state), edited);
  assert.deepEqual(await readdir(join(base, 'archive-v1')), files);
  await assert.rejects(service.buildPlan('s', { script }), /先预览/);
  await writeFile(join(root, script), text.replace('早上好', '今天天气如何'));
  await assert.rejects(
    service.buildPlan('s', { script, expectedRevision: first.revision, expectedProposal: preview.revision }),
    /重新预览/
  );
  assert.deepEqual(await readFile(state), edited);
  const next = await service.buildPlan('s', { script, previewOnly: true, expectedRevision: first.revision });
  assert.ok(next.shots[0]!.issues.some((i) => i.code === 'EDIT_NEEDS_REVIEW' && i.severity === 'error'));
  const applied = await service.buildPlan('s', {
    script,
    expectedRevision: first.revision,
    expectedProposal: next.revision
  });
  assert.equal(applied.revision, next.revision);
  assert.equal((await archive({ action: 'list', kind: 'script' })).total, 2);
  const past = await archive({ action: 'list', kind: 'snapshot', query: first.revision });
  assert.equal(past.total, 1);
  assert.equal(
    (await archive({ action: 'read', id: past.entries[0]!.id })).rows?.[0]?.direction,
    '特写。青禾：早上好。'
  );
  const output = await service.ensureOutputDir('s', { dir: '输出' });
  assert.notEqual(output.revision, next.revision);
  await assert.rejects(
    service.buildPlan('s', { script, expectedRevision: next.revision, expectedProposal: next.revision }),
    /先预览|其他窗口/
  );
});

test('账号隔离：目录只读回看过滤无关回执，退出账号后不能回看或修改原工程', async (t) => {
  const { service, script, dataDir, archive, base } = await fixture(t);
  const plan = await service.buildPlan('s', { script });
  const repo = new StudioRepository(base);
  const original = await repo.readWorkspaceState();
  const project = {
    id: 555,
    name: '甲工程',
    workflow: 1,
    type: 1,
    styleType: 1,
    workbenchUrl: 'https://example.invalid/'
  };
  const owned = { ...plan, revision: 'test-rev', ownerScope: 'A', selectedProject: project };
  const testState = { ...original, plan: owned, selectedProject: project };
  await repo.saveWorkspaceState(testState);
  for (const [id, owner, projectId, lineage] of [
    ['1', 'A', 555, plan.shots[0]!.lineage],
    ['2', 'A', 555, 'earlier'],
    ['3', 'B', 555, 'other'],
    ['4', 'A', 556, 'other']
  ] as const) {
    await repo.upsertJob({
      ownerScope: owner,
      projectId,
      shotId: '1-1',
      status: 'succeeded',
      requestId: id,
      taskId: id,
      lineage,
      createdAt: 1,
      prompt: 'private',
      videoUrl: 'secret'
    } as VideoJobRecord);
  }
  const checkpoint = await repo.checkpoint(await repo.readWorkspaceState());
  const access = (owner: string, id?: number) => owner === 'A' && id === 555;
  const pg = await queryShelf(dataDir, { action: 'read', id: checkpoint.id }, access);
  assert.equal(pg.entries[0]!.receipts, 2);
  assert.deepEqual(
    pg.rows![0]!.receipts!.map((j) => j.matching),
    [true, false]
  );
  assert.doesNotMatch(JSON.stringify(pg), /secret|private|ownerScope/);
  assert.equal((await archive({ action: 'list', kind: 'current' })).total, 0);
  await assert.rejects(archive({ action: 'read', id: checkpoint.id }), /未找到/);
  await assert.rejects(service.getView('s'), /当前账号/);
  await assert.rejects(service.readShots('s', {}), /当前账号/);
  await assert.rejects(
    service.directShots('s', { revision: 'test-rev', rows: [{ id: '1-1', direction: '青禾：早上好。' }] }),
    /当前账号/
  );
});

test('快照校验失败中止状态覆盖；只改未引用的图库或来源摘要也产生新修订', async (t) => {
  const { service, script, base, state, archive } = await fixture(t);
  const p = await service.buildPlan('s', { script });
  const saved = await archive({ action: 'save', revision: p.revision });
  const repo = new StudioRepository(base),
    current = await repo.readWorkspaceState();
  const fixtureAsset = { label: '不入画', refKey: 'x', digest: 'x' } as CatalogAsset;
  assert.equal(planRevision(p, current.options), p.revision);
  assert.notEqual(planRevision({ ...p, assetsCatalog: [fixtureAsset] }, current.options), p.revision);
  assert.notEqual(planRevision({ ...p, sourceDigest: 'changed' }, current.options), p.revision);
  const original = await readFile(state);
  await writeFile(join(base, 'archive-v1', saved.entries[0]!.id + '.gz'), 'broken');
  await assert.rejects(archive({ action: 'read', id: saved.entries[0]!.id }), /摘要/);
  await assert.rejects(repo.saveWorkspaceState({ ...current, plan: null }), /校验失败/);
  assert.deepEqual(await readFile(state), original);
});

test('普通阵型与手工调度隔离，下午内外场次保留；编号闪切不把下一段演员带入现实', async (t) => {
  const { root, script } = await fixture(t);
  const lines = [
    '1-1 渡口 · 午后 外',
    '人物：青禾、书生、信使（VO）',
    '△ 青禾睁开眼睛。',
    '△【闪切1】青禾走向小船。',
    '△【闪回2】书生抢走青禾的信。',
    '△ 闪切结束，青禾睁开眼睛。',
    '信使（VO）：慢着。'
  ];
  const pre = runBlockingPreplan(lines);
  const stage = pre.stages[0]!;
  assert.equal(stage.place, '渡口');
  assert.equal(stage.timeOfDay, '午后');
  assert.deepEqual(Object.keys(stage.positions), ['青禾']);
  assert.deepEqual(stage.inserts?.[4]?.names, ['青禾']);
  assert.deepEqual(stage.inserts?.[5]?.names, ['青禾', '书生']);
  assert.ok(!stage.inserts?.[6]);
  const explicit = runBlockingPreplan(lines, {
    shots: { '1-1A': { formation: '固定', actors: [{ name: '青禾', x: 4, y: 6, angle: 89 }] } }
  });
  assert.equal(explicit.stages[0]?.positions.青禾?.x, 4);
  await writeFile(join(root, script), lines.join('\n'));
  const imgs = ['1！5青禾', '1-1（闪回1）青禾', '1-1（闪回2）青禾', '1-1（闪回2）书生', '1-1渡口 午后 外'].map(
    (label, i): CatalogAsset => {
      const kind = i === 4 ? 'scene' : 'character';
      return {
        id: String(i),
        kind,
        label,
        ...parseAssetLabel(label, kind),
        source: 'cloud',
        refKey: label,
        url: `https://example.invalid/${i}.png`,
        digest: 'img' + i
      };
    }
  );
  const plan = await buildProjectPlan({
    workspaceRoot: root,
    ownerScope: 'local',
    modelPool: [],
    templates: await PromptTemplateRegistry.loadDefault(),
    cloudAssets: imgs,
    options: { script, mode: 'workbench', maxSeconds: 45, templateId: 'realistic-cn-vertical' }
  });
  // Rhythm rules split the scene into short shots; flashback references stay on their own shots.
  const openShot = plan.shots.find((s) => s.source.startsWith('△ 青禾睁开眼睛'))!;
  assert.deepEqual(
    openShot.references.map((r) => r.slotKey),
    ['人物·青禾', '场景·渡口']
  );
  const flash1Shot = plan.shots.find((s) => s.source.includes('【闪切1】'))!;
  assert.deepEqual(
    flash1Shot.references.map((r) => r.slotKey),
    ['人物·青禾（闪回1）', '场景·渡口']
  );
  const flash2Shot = plan.shots.find((s) => s.source.includes('【闪回2】'))!;
  assert.deepEqual(
    flash2Shot.references.map((r) => r.slotKey),
    ['人物·青禾（闪回2）', '人物·书生（闪回2）', '场景·渡口']
  );
  assert.ok(flash2Shot.prefix.includes('仅用于闪回2'));
  const voiceShot = plan.shots.find((s) => s.source.includes('信使（VO）'))!;
  assert.deepEqual(voiceShot.voiceOnly, ['信使']);
  for (const item of plan.shots) {
    assert.ok(item.estimatedSeconds <= 5, `shot too long: ${item.estimatedSeconds}s`);
  }
  const split = await buildProjectPlan({
    workspaceRoot: root,
    ownerScope: 'local',
    modelPool: [],
    templates: await PromptTemplateRegistry.loadDefault(),
    cloudAssets: imgs,
    options: { script, mode: 'workbench', maxSeconds: 4, templateId: 'realistic-cn-vertical' }
  });
  const second = split.shots.find((s) => s.source.startsWith('△【闪回2】'))!;
  assert.deepEqual(Object.keys(second.positions), ['青禾', '书生']);
  assert.equal(second.previousShotId, undefined);
  assert.equal(
    second.references.some((r) => r.kind === 'tail_frame'),
    false
  );
  const first = split.shots.find((s) => s.source.includes('【闪切1】'))!;
  assert.ok(!first.references.some((r) => r.name === '书生'));
});

test('工程库可跨目录查找、分页，返回快照中不包含路径凭据，已移走的原件仍能回看', async (t) => {
  const { root, archive, service, script } = await fixture(t);
  const side = join(root, '工程乙');
  await mkdir(side);
  for (let i = 1; i <= 20; i++) {
    const f = `剧本-${i}.txt`;
    await writeFile(join(side, f), `故事 ${i}`);
    await archive({ action: 'store', workspaceDir: side, script: f });
  }
  const page1 = await archive({ action: 'list', query: '工程乙' });
  const page2 = await archive({ action: 'list', query: '工程乙', offset: 18 });
  assert.equal(page1.entries.length, 18);
  assert.equal(page2.entries.length, 2);
  assert.equal(new Set([...page1.entries, ...page2.entries].map((e) => e.id)).size, 20);
  const item = page1.entries[0]!;
  const source = resolve(side, item.script);
  assert.equal(dirname(source), side);
  assert.ok(/^剧本-\d+\.txt$/.test(basename(source)));
  assert.equal(await realpath(source), source);
  await rm(source);
  assert.ok((await archive({ action: 'read', id: item.id })).rows?.[0]?.source.startsWith('故事 '));
  const current = await service.buildPlan('s', { script });
  const snap = await archive({ action: 'save', revision: current.revision });
  assert.equal((await archive({ action: 'read', id: snap.entries[0]!.id })).rows?.[0]?.id, '1-1');
  assert.ok((await archive({ action: 'list', kind: 'current' })).entries.every((e) => e.root === root));
});
