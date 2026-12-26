import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEpisodeSelection, formatEpisodeSelection } from '../../src/shared/episodes.ts';
import { buildProjectPlan } from '../../src/core/planner.ts';
import { PromptTemplateRegistry } from '../../src/core/templates.ts';
import { normalizeVideoModelsCatalog } from '../../src/core/model-resolver.ts';

const here = dirname(fileURLToPath(import.meta.url));

test('parseEpisodeSelection and formatEpisodeSelection support ranges and lists', () => {
  assert.deepEqual(parseEpisodeSelection('1-3,5'), [1, 2, 3, 5]);
  assert.deepEqual(parseEpisodeSelection('7、2-4、2'), [2, 3, 4, 7]);
  assert.equal(parseEpisodeSelection(''), undefined);
  assert.equal(formatEpisodeSelection([1, 2, 3, 5, 7, 8]), '1-3,5,7-8');
  assert.throws(() => parseEpisodeSelection('1-abc'), /集数/);
  assert.throws(() => parseEpisodeSelection('5-3'), /集数/);
});

test('buildProjectPlan filters shots to selected episodes while keeping full-episode default', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'jiangxu-episodes-'));
  try {
    await writeFile(
      join(workspace, '分集测试.txt'),
      [
        '第1集 初遇',
        '1-1 房间 内 日',
        '人物：甲、乙',
        '△ 甲坐在桌边。',
        '甲：第一集的台词。',
        '第2集 再会',
        '2-1 街道 外 夜',
        '人物：甲、乙',
        '△ 乙从远处走来。',
        '乙：第二集的台词。'
      ].join('\n'),
      'utf8'
    );
    const modelsSnap = JSON.parse(
      await readFile(resolve(here, '../fixtures/models-live-snapshot.json'), 'utf8')
    );
    const modelPool = normalizeVideoModelsCatalog(modelsSnap, 6);
    const templates = await PromptTemplateRegistry.loadDefault();
    const base = {
      workspaceRoot: workspace,
      ownerScope: 'owner-test',
      selectedProject: {
        id: 9425,
        name: '测试项目',
        workflow: 1,
        type: 5,
        styleType: 2,
        workbenchUrl: 'https://judian.lingjudongman.com/spa/home'
      },
      cloudAssets: [],
      cloudSyncNotes: [],
      modelPool,
      templates
    };
    const options = {
      script: '分集测试.txt',
      mode: 'workbench' as const,
      templateId: 'realistic-cn-vertical',
      modelCode: 'happywan-mv',
      aspectRatio: '9:16',
      resolution: '480p',
      maxSeconds: 30
    };

    const ep2 = await buildProjectPlan({ ...base, options: { ...options, episodeSelection: [2] } });
    assert.deepEqual(ep2.availableEpisodes, [1, 2]);
    assert.deepEqual(ep2.episodeSelection, [2]);
    assert.ok(ep2.shots.length > 0);
    assert.ok(ep2.shots.every((s) => s.episode === 2));

    const all = await buildProjectPlan({ ...base, options });
    assert.equal(all.episodeSelection, undefined);
    const episodes = [...new Set(all.shots.map((s) => s.episode))].sort((a, b) => a - b);
    assert.deepEqual(episodes, [1, 2]);

    await assert.rejects(
      () => buildProjectPlan({ ...base, options: { ...options, episodeSelection: [99] } }),
      /不在剧本中/
    );
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
