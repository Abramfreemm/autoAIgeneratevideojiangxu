import assert from 'node:assert/strict';
import test from 'node:test';
import { runBlockingPreplan } from '../../src/blocking/index.ts';
import {
  formatEnglishDialogue,
  formatOverseasScriptDialogue,
  isDialogueText,
  splitBilingualPairs
} from '../../src/core/bilingual.ts';
import { PromptTemplateRegistry } from '../../src/core/templates.ts';
import { segmentSceneWithDP } from '../../src/core/segmenter.ts';
import { compileShotPrompt } from '../../src/core/prompt-compiler.ts';

test('splitBilingualPairs pairs adjacent CN/EN lines', () => {
  const lines: Array<[number, string]> = [
    [1, '人物：格雷'],
    [2, 'Characters: GRAY'],
    [3, '△ 格雷抬头。'],
    [4, '△ Gray looks up.'],
    [5, '格雷：他们叫我利维坦。'],
    [6, 'GRAY: They call me Leviathan.']
  ];
  const { primary, translations } = splitBilingualPairs(lines);
  assert.deepEqual(
    primary.map(([n]) => n),
    [1, 3, 5]
  );
  assert.equal(translations.get(1), 'Characters: GRAY');
  assert.equal(translations.get(3), '△ Gray looks up.');
  assert.equal(translations.get(5), 'GRAY: They call me Leviathan.');
});

test('formatEnglishDialogue emits English line with Chinese tone parentheses', () => {
  const out1 = formatEnglishDialogue(
    'GRAY (O.S., holding back his anger, speaking slowly and clipping the last word): A few minutes ago, they were laughing at me.',
    '格雷VO（压着火、语速慢、尾字咬断）：就在几分钟前，他们还在笑我。'
  );
  assert.equal(out1, 'GRAY (O.S.): "A few minutes ago, they were laughing at me."（压着火、语速慢、尾字咬断）');

  const out2 = formatEnglishDialogue(
    'DAX (V.O., over the loudspeaker, laughing, drawing it out): Go on, run. Faster.',
    '达克斯VO（扩音、带笑、故意拖长尾音）：跑啊。跑快点。'
  );
  assert.equal(out2, 'DAX (V.O.): "Go on, run. Faster."（扩音、带笑、故意拖长尾音）');

  const out3 = formatEnglishDialogue('JULIAN: "Marina? Are you crazy?!"');
  assert.ok(out3.startsWith('JULIAN: "Marina? Are you crazy?!"（'));
  assert.ok(out3.includes('语速快'));
});

test('overseas template prints faithful script lines with English OS dialogue and @图N guide', async () => {
  const raw = [
    '1-2：日 内 穹顶赛场',
    '1-2 DAY - INT. DOME ARENA',
    '人物：格雷、达克斯',
    'Characters: GRAY',
    '△ 格雷侧身闪开一发热弹。',
    '△ Gray twists away from a thermal round.',
    '格雷VO（压着火、语速慢、尾字咬断）：就在几分钟前，他们还在笑我。',
    'GRAY (O.S., holding back his anger, speaking slowly and clipping the last word): A few minutes ago, they were laughing at me.',
    '达克斯VO（扩音、带笑、故意拖长尾音）：跑啊。跑快点。',
    'DAX (V.O., over the loudspeaker, laughing, drawing it out): Go on, run. Faster.'
  ];
  const preplan = runBlockingPreplan(raw, { lead: '格雷', main: ['格雷', '达克斯'] });
  const template = (await PromptTemplateRegistry.loadDefault()).get('realistic-overseas-vertical');

  const stages = preplan.stages.map((stage) => ({
    ...stage,
    body: stage.body.map(([lineNo, text]): [number, string] => {
      const en = stage.translations?.[lineNo];
      if (en && isDialogueText(text)) return [lineNo, formatOverseasScriptDialogue(en, text)];
      return [lineNo, text];
    })
  }));
  const groups = segmentSceneWithDP(stages, 30);
  const beats = groups.flatMap((g) => g.beats);
  const out = compileShotPrompt({
    mode: 'workbench',
    template,
    modelCode: 'happywan-mv',
    heading: '1-2 DAY - INT. DOME ARENA',
    duration: 30,
    references: [
      {
        slotKey: '人物·格雷',
        kind: 'character',
        name: '格雷',
        label: '格雷',
        source: 'cloud',
        refKey: 'c1',
        confidence: 'exact',
        choices: [],
        locked: false
      },
      {
        slotKey: '场景·穹顶赛场',
        kind: 'scene',
        name: '穹顶赛场',
        label: '穹顶赛场',
        source: 'cloud',
        refKey: 's1',
        confidence: 'exact',
        choices: [],
        locked: false
      }
    ],
    positions: { 格雷: { x: -1, y: 0, z: 0, angle: 90, pose: '站' } },
    voiceOnly: [],
    source: beats.map((b) => b.text).join('\n'),
    beats,
    hasPreviousInScene: false
  });

  assert.ok(out.prefix.includes('短剧分镜，9:16竖屏'));
  assert.ok(out.prefix.includes('单镜时长：1.5–5 秒'));
  assert.ok(out.prefix.includes('禁止连续 3 个以上相同景别'));
  assert.ok(out.prefix.includes('禁止无必要慢动作、长静止和空镜填充'));
  assert.ok(out.prefix.includes('@图1为格雷人物形象参考'));
  assert.ok(out.prefix.includes('@图2为穹顶赛场场景参考'));
  assert.ok(out.prefix.includes('角色嘴部必须闭合'));
  assert.ok(out.direction.includes('△ 格雷侧身闪开一发热弹。'));
  assert.ok(
    out.direction.includes('△格雷VO（压着火、语速慢、尾字咬断）： A few minutes ago, they were laughing at me.')
  );
  assert.ok(out.direction.includes('△达克斯VO（扩音、带笑、故意拖长尾音）： Go on, run. Faster.'));
  assert.ok(!out.direction.includes('就在几分钟前'));
  assert.ok(!out.direction.includes('跑啊'));
  assert.ok(out.direction.includes('格雷侧身闪开一发热弹'));
});
