import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RHYTHM,
  RHYTHM_PROMPT_RULES,
  chooseShotSize,
  countContentChars,
  estimateSecondsByChars
} from '../../src/core/rhythm.ts';
import { estimateLineSeconds, segmentSceneWithDP } from '../../src/core/segmenter.ts';
import { compileShotPrompt } from '../../src/core/prompt-compiler.ts';
import { PromptTemplateRegistry } from '../../src/core/templates.ts';
import type { BlockingStageState, ScriptBeat } from '../../src/shared/types.ts';

function stageWith(body: Array<[number, string]>): BlockingStageState {
  return {
    id: 's',
    ep: 1,
    scene: '1-1',
    heading: '1-1 客厅 内 夜',
    place: '客厅',
    timeOfDay: '夜',
    line: 1,
    listed: ['甲', '乙'],
    present: ['甲', '乙'],
    voiceOnly: [],
    status: '独立',
    positions: {},
    body,
    inferred: false
  } as unknown as BlockingStageState;
}

test('节奏规则：每行按 12 字/秒 + 0.25 秒停顿估算，不再封顶为 5 秒', () => {
  assert.equal(RHYTHM.charsPerSecond, 12);
  assert.equal(countContentChars('你好，世界！'), 4);
  assert.equal(estimateSecondsByChars('字'.repeat(24)), 2);
  assert.equal(estimateLineSeconds('甲：' + '字'.repeat(24)), 2.25);
  assert.equal(estimateLineSeconds('△ ' + '字'.repeat(36)), 3.25);
  assert.ok(estimateLineSeconds('△ ' + '字'.repeat(120)) > 10);
});

test('节奏规则：忠实保留剧本原文，整场按原文时长合并为一个生成段', () => {
  const lines: Array<[number, string]> = [
    [1, '△ 破土屋四壁漏风，窗外大雪纷飞。'],
    [2, '陆大丫（声音发抖）：爹，毒后娘卷走最后半袋米跟赵员外跑了……您刚清醒，先把这点葛根垫巴一口。'],
    [3, '△ 陆川眼眶发红，背身将葛根和橡子拢进袖中。'],
    [4, '陆石头（抱膝大哭）：大姐二姐，石头没吃的给爹爹了，呜呜呜……']
  ];
  const groups = segmentSceneWithDP([stageWith(lines)], RHYTHM.maxSegmentSeconds);
  assert.equal(groups.length, 1, 'a ~10s scene stays one generated segment');
  assert.equal(
    groups[0]!.units.map((u) => u.text).join('\n'),
    lines.map(([, text]) => text).join('\n'),
    'original lines are kept verbatim (no split prefix, no rewrite)'
  );
  assert.ok(groups[0]!.estimatedSeconds > 5);
  assert.ok(groups[0]!.estimatedSeconds <= RHYTHM.maxSegmentSeconds);
  const expected = lines.reduce((sum, [, text]) => sum + estimateLineSeconds(text), 0);
  assert.ok(Math.abs(groups[0]!.estimatedSeconds - expected) < 0.2);
});

test('节奏规则：字数对应时长（约 292 字 ≈ 26 秒），超过单段上限的整场才自动拆段', () => {
  // Six lines × 48 content chars = 288 chars; 288/12 + 6×0.25 = 25.5s ≈ the 292字→26秒 example.
  const block: Array<[number, string]> = Array.from({ length: 6 }, (_, i) => [i + 1, '△ ' + '字'.repeat(48)]) as Array<
    [number, string]
  >;
  const single = segmentSceneWithDP([stageWith(block)], RHYTHM.maxSegmentSeconds);
  assert.equal(single.length, 1);
  assert.ok(Math.abs(single[0]!.estimatedSeconds - 25.5) < 0.2);

  const long: Array<[number, string]> = Array.from({ length: 18 }, (_, i) => [i + 1, '△ ' + '字'.repeat(36)]) as Array<
    [number, string]
  >;
  const groups = segmentSceneWithDP([stageWith(long)], RHYTHM.maxSegmentSeconds);
  assert.ok(groups.length >= 2, 'a ~58s scene splits into multiple generated segments');
  for (const group of groups) {
    assert.ok(group.estimatedSeconds > 10, `segment too fragmented: ${group.estimatedSeconds}s`);
    assert.ok(
      group.estimatedSeconds <= RHYTHM.maxSegmentSeconds + 0.05,
      `segment over cap: ${group.estimatedSeconds}s`
    );
  }
  assert.equal(
    groups
      .flatMap((g) => g.units)
      .map((u) => u.text)
      .join('\n'),
    long.map(([, text]) => text).join('\n'),
    'all original lines are preserved in order across segments'
  );
});

test('节奏规则：段内小镜头景别不三连相同，运镜仅限固定/极慢推/轻微跟', async () => {
  const history: Array<'特写' | '近景' | '中近景' | '中景' | '中全景'> = [];
  const sizes: Array<'特写' | '近景' | '中近景' | '中景' | '中全景'> = [];
  for (let i = 0; i < 5; i++) {
    const chosen = chooseShotSize('近景', history);
    sizes.push(chosen);
    history.push(chosen);
  }
  for (let i = 2; i < sizes.length; i++) {
    assert.ok(!(sizes[i] === sizes[i - 1] && sizes[i] === sizes[i - 2]), `3 same sizes in a row: ${sizes.join(',')}`);
  }

  const beats: ScriptBeat[] = [1, 2, 3, 4, 5].map((line) => ({
    line,
    startSec: line - 1,
    endSec: line,
    cue: '近景，固定镜头，说完即切',
    text: `甲：第${line}句`
  }));
  const template = (await PromptTemplateRegistry.loadDefault()).get('realistic-cn-vertical');
  const out = compileShotPrompt({
    mode: 'workbench',
    template: { ...template, promptLayout: 'overseas-shot-table' },
    modelCode: 'happywan-mv',
    heading: '1-1 客厅 内 夜',
    duration: 10,
    references: [],
    positions: {},
    voiceOnly: [],
    source: beats.map((b) => b.text).join('\n'),
    beats,
    hasPreviousInScene: false
  });
  const rows = out.direction.split('\n').map((line) => line.split('\t'));
  assert.equal(rows.length, 5);
  const allowedCameras = new Set(['固定镜头', '极慢推', '轻微跟']);
  rows.forEach((row, idx) => {
    assert.ok(allowedCameras.has(row[2]!), `camera not allowed: ${row[2]}`);
    if (idx >= 2) {
      assert.ok(
        !(row[1] === rows[idx - 1]![1] && row[1] === rows[idx - 2]![1]),
        `3 same shot sizes in a row: ${rows.map((r) => r[1]).join(',')}`
      );
    }
  });
});

test('节奏规则：两套内置模板正文都包含完整节奏硬性规则（并说明单镜指段内小镜头）', async () => {
  const registry = await PromptTemplateRegistry.loadDefault();
  for (const template of registry.list()) {
    for (const line of RHYTHM_PROMPT_RULES.split('\n')) {
      assert.ok(template.body.includes(line), `${template.id} missing rhythm rule: ${line}`);
    }
    assert.ok(template.body.includes('单镜时长：1.5–5 秒'));
    assert.ok(template.body.includes('以下“单镜”指本段生成视频内部的小镜头'));
    assert.ok(template.body.includes('整段时长由本段原文按约 12 字/秒自动计算'));
    assert.ok(!template.body.includes('单镜头最长不超过3秒'));
  }
});

test('节奏规则：镜头提示词写明整段时长对应的原文、字数与镜内小镜头节奏', async () => {
  const template = (await PromptTemplateRegistry.loadDefault()).get('realistic-cn-vertical');
  const out = compileShotPrompt({
    mode: 'workbench',
    template,
    modelCode: 'happywan-mv',
    heading: '1-1 客厅 内 夜',
    duration: 26,
    references: [],
    positions: {},
    voiceOnly: [],
    source: '甲：我们走吧。',
    beats: [{ line: 1, startSec: 0, endSec: 1.5, cue: '近景，固定镜头，说完即切', text: '甲：我们走吧。' }],
    hasPreviousInScene: false
  });
  assert.ok(out.prefix.includes('本镜节奏：整段 26 秒对应原文约 5 字（约 12 字/秒）'));
  assert.ok(out.prefix.includes('请在镜内按节奏规则拆成 1.5–5 秒小镜头'));
  assert.ok(out.prefix.includes('每个小镜头 1 个主要动作 + 最多 1 句台词'));
  assert.ok(out.prefix.includes('不补空镜、不慢放、不长静止'));
  // The rhythm line is guidance only; the spoken source stays unchanged.
  assert.equal(out.direction, '甲：我们走吧。');
});
