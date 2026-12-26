import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectPlan } from '../../src/core/planner.ts';
import { buildIssueReport, ISSUE_ACTION_HINTS } from '../../src/core/issue-report.ts';
import { PromptTemplateRegistry } from '../../src/core/templates.ts';
import { normalizeVideoModelsCatalog } from '../../src/core/model-resolver.ts';

const here = dirname(fileURLToPath(import.meta.url));

test('buildIssueReport writes per-shot blocking records with reference status and suggestions', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'jiangxu-report-'));
  try {
    await writeFile(
      join(workspace, '报告测试.txt'),
      [
        '1-1 房间 内 日',
        '人物：缺图角色',
        '△ 缺图角色坐下。',
        '缺图角色：测试台词。'
      ].join('\n'),
      'utf8'
    );
    const modelsSnap = JSON.parse(
      await readFile(resolve(here, '../fixtures/models-live-snapshot.json'), 'utf8')
    );
    const modelPool = normalizeVideoModelsCatalog(modelsSnap, 6);
    const templates = await PromptTemplateRegistry.loadDefault();
    const plan = await buildProjectPlan({
      workspaceRoot: workspace,
      ownerScope: 'owner-test',
      cloudAssets: [
        {
          id: 'scene-1',
          kind: 'scene',
          source: 'cloud',
          label: '房间-日',
          baseName: '房间',
          state: '日',
          sceneTags: [],
          url: 'https://qcdn-ai.lingjudongman.com/room.png',
          refKey: 'scene-1',
          digest: 'scene-digest',
          projectId: 9425
        }
      ],
      cloudSyncNotes: [],
      modelPool,
      templates,
      options: {
        script: '报告测试.txt',
        mode: 'workbench',
        templateId: 'realistic-cn-vertical',
        modelCode: 'happywan-mv',
        aspectRatio: '9:16',
        resolution: '480p',
        maxSeconds: 30
      }
    });
    const report = buildIssueReport(plan, workspace);
    assert.equal(report.data.summary.blockingShots, 1);
    assert.ok(report.markdown.includes('# 匠序 · 问题镜头清单'));
    assert.ok(report.markdown.includes('MISSING_ASSET'));
    assert.ok(report.markdown.includes('缺图角色'));
    assert.ok(report.markdown.includes(ISSUE_ACTION_HINTS.MISSING_ASSET!));
    assert.ok(report.markdown.includes('**参考图状态：**'));
    assert.ok(report.markdown.includes('**修改建议：**'));
    assert.equal(report.data.shots[0]!.issues[0]!.code, 'MISSING_ASSET');
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
