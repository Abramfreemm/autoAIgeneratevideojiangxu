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

const isDialogue = (text: string) => /^[^△▲：:]{1,30}[：:]/.test(text);
const stripSpeaker = (text: string) => text.replace(/^△?[^\s△▲：:]{1,30}[：:]/, '');

test('节奏规则：每秒 12 字估算并限制在 1.5–5 秒', () => {
  assert.equal(RHYTHM.charsPerSecond, 12);
  assert.equal(countContentChars('你好，世界！'), 4);
  assert.equal(estimateSecondsByChars('字'.repeat(12)), 1.5);
  assert.equal(estimateSecondsByChars('字'.repeat(36)), 3);
  assert.equal(estimateSecondsByChars('字'.repeat(120)), 5);
  assert.equal(estimateSecondsByChars('短'), 1.5);
  assert.equal(estimateLineSeconds('甲：' + '字'.repeat(24)), 2);
  assert.equal(estimateLineSeconds('△ ' + '字'.repeat(36)), 3);
});

test('节奏规则：超长台词拆成不超过 18 字的短句，超长动作按镜头上限拆分', () => {
  const longLine = '甲：第一句话很长很长需要拆开才能符合节奏要求然后第二句也很长需要继续拆开来。';
  const groups = segmentSceneWithDP([stageWith([[1, longLine]])], 45);
  const units = groups.flatMap((g) => g.units);
  assert.ok(units.length >= 2, 'long dialogue should be split');
  for (const unit of units) {
    assert.ok(unit.text.startsWith('甲：'), 'each chunk keeps the speaker prefix');
    const content = stripSpeaker(unit.text).replace(/[\s\p{P}△▲]/gu, '');
    assert.ok(Array.from(content).length <= 18, `chunk over 18 chars: ${unit.text}`);
    assert.ok(unit.cost >= 1.5 && unit.cost <= 5);
  }
  assert.equal(units.map((u) => stripSpeaker(u.text)).join(''), stripSpeaker(longLine));

  const longAction = '△ ' + '动作描写'.repeat(20) + '。';
  const actionGroups = segmentSceneWithDP([stageWith([[1, longAction]])], 45);
  for (const group of actionGroups) {
    assert.ok(group.estimatedSeconds <= 5, `action shot over 5s: ${group.estimatedSeconds}`);
  }
  assert.equal(
    actionGroups
      .flatMap((g) => g.units)
      .map((u) => u.text)
      .join(''),
    longAction
  );
});

test('节奏规则：一个镜头最多一个动作加一句台词，且不播放超过 5 秒', () => {
  const groups = segmentSceneWithDP(
    [
      stageWith([
        [1, '△ 甲推开门。'],
        [2, '甲：你来了。'],
        [3, '乙：我来了。'],
        [4, '△ 乙坐下。'],
        [5, '甲：坐吧。']
      ])
    ],
    45
  );
  for (const group of groups) {
    const dialogues = group.units.filter((u) => isDialogue(u.text));
    const actions = group.units.filter((u) => !isDialogue(u.text));
    assert.ok(dialogues.length <= 1, 'at most one dialogue per shot');
    assert.ok(actions.length <= 1, 'at most one action per shot');
    assert.ok(group.estimatedSeconds >= 1.5 && group.estimatedSeconds <= 5);
    for (const beat of group.beats) {
      assert.ok(beat.endSec - beat.startSec >= 1.5 - 1e-9);
      assert.ok(beat.endSec - beat.startSec <= 5 + 1e-9);
    }
  }
  assert.ok(groups.length >= 3, 'dialogue lines no longer pile into one long shot');
});

test('节奏规则：景别不三连相同，运镜仅限固定/极慢推/轻微跟', async () => {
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
    duration: 5,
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

test('节奏规则：两套内置模板正文都包含完整节奏硬性规则', async () => {
  const registry = await PromptTemplateRegistry.loadDefault();
  for (const template of registry.list()) {
    for (const line of RHYTHM_PROMPT_RULES.split('\n')) {
      assert.ok(template.body.includes(line), `${template.id} missing rhythm rule: ${line}`);
    }
    assert.ok(template.body.includes('单镜时长：1.5–5 秒'));
    assert.ok(!template.body.includes('单镜头最长不超过3秒'));
  }
});

test('节奏规则：镜头提示词写明该镜时长对应的原文与字数适配', async () => {
  const template = (await PromptTemplateRegistry.loadDefault()).get('realistic-cn-vertical');
  const out = compileShotPrompt({
    mode: 'workbench',
    template,
    modelCode: 'happywan-mv',
    heading: '1-1 客厅 内 夜',
    duration: 4,
    references: [],
    positions: {},
    voiceOnly: [],
    source: '甲：我们走吧。',
    beats: [{ line: 1, startSec: 0, endSec: 1.5, cue: '近景，固定镜头，说完即切', text: '甲：我们走吧。' }],
    hasPreviousInScene: false
  });
  assert.ok(out.prefix.includes('本镜节奏：4 秒对应原文约 5 字（约 12 字/秒）'));
  assert.ok(out.prefix.includes('只演 1 个主要动作 + 最多 1 句台词'));
  assert.ok(out.prefix.includes('不补空镜、不慢放、不长静止'));
  // The rhythm line is guidance only; the spoken source stays unchanged.
  assert.equal(out.direction, '甲：我们走吧。');
});
