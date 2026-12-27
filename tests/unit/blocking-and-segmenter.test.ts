import assert from 'node:assert/strict';
import test from 'node:test';
import { extractScriptLinesFromBuffer } from '../../src/blocking/docx.ts';
import { runBlockingPreplan } from '../../src/blocking/index.ts';
import { segmentSceneWithDP, estimateLineSeconds } from '../../src/core/segmenter.ts';
import { deflateRawSync } from 'node:zlib';

function buildMinimalDocx(text: string): Buffer {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${text
    .split('\n')
    .map((line) => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`)
    .join('')}</w:body></w:document>`;
  const compressed = deflateRawSync(Buffer.from(xml, 'utf8'));
  const fileName = Buffer.from('word/document.xml', 'utf8');
  const localHeader = Buffer.alloc(30);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(Buffer.from(xml, 'utf8').length, 22);
  localHeader.writeUInt16LE(fileName.length, 26);
  const localPart = Buffer.concat([localHeader, fileName, compressed]);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(Buffer.from(xml, 'utf8').length, 24);
  central.writeUInt16LE(fileName.length, 28);
  central.writeUInt32LE(0, 42);
  const centralPart = Buffer.concat([central, fileName]);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralPart.length, 12);
  eocd.writeUInt32LE(localPart.length, 16);

  return Buffer.concat([localPart, centralPart, eocd]);
}

test('DOCX extractor decodes compressed UTF-8 lines without third-party deps', () => {
  const docBuf = buildMinimalDocx('第1集 测试\n1-1 车站 内 夜\n林岚：你好');
  const lines = extractScriptLinesFromBuffer(docBuf, 'test.docx');
  assert.deepEqual(lines, ['第1集 测试', '1-1 车站 内 夜', '林岚：你好']);
});

test('blocking preplan assigns unique palette, positions, and voice separation', () => {
  const rawLines = [
    '第1集 迟到的信',
    '1-1 车站 内 夜',
    '人物：林岚、周远、广播员（VO）',
    '△ 林岚把信封压在长椅上，抬头看钟。',
    '林岚：末班车已经开走了，你为什么还在这里？',
    '周远：因为你落下的这封信，收件人写的是我。',
    '△ 周远伸手去拿，林岚按住信封，摇了摇头。',
    '1-2 街道 外 夜',
    '△ 一辆出租车在雨中停下。',
    '林岚：走吧。'
  ];
  const result = runBlockingPreplan(rawLines, { lead: '林岚', main: ['林岚', '周远'] });
  assert.equal(result.sceneCount, 2);
  assert.equal(result.lead, '林岚');
  assert.equal(result.colors['林岚'], '#E31525');
  assert.ok(/^#[A-F0-9]{6}$/.test(result.colors['周远'] ?? ''));
  assert.notEqual(result.colors['林岚'], result.colors['周远']);
  assert.equal(result.stages.length, 2);
  assert.ok(result.stages[0]!.present.includes('林岚'));
  assert.ok(result.stages[0]!.present.includes('周远'));
  assert.ok(result.stages[0]!.voiceOnly.includes('广播员'));
});

test('bilingual CN/EN adjacent scene headers are merged without duplicate scene errors', () => {
  const raw = [
    '1-1：夜 内 黑水池',
    '1-1 NIGHT - INT. BLACKWATER POOL',
    '人物：格雷',
    '△ 格雷抬头看着水面。',
    '格雷：他们叫我利维坦。',
    '1-2：日 内 穹顶赛场·矩阵擂台',
    '1-2 DAY - INT. DOME ARENA - MATRIX RING',
    '人物：格雷',
    '△ 格雷在台面上奔跑。',
    '格雷：跑啊。'
  ];
  const preplan = runBlockingPreplan(raw, { lead: '格雷', main: ['格雷'] });
  assert.equal(preplan.sceneCount, 2);
  assert.equal(preplan.episodeCount, 1);
  assert.equal(preplan.stages[0]!.place, '黑水池');
  assert.equal(preplan.stages[0]!.timeOfDay, '夜');
  assert.equal(preplan.stages[1]!.place, '穹顶赛场·矩阵擂台');
  assert.equal(preplan.stages[1]!.timeOfDay, '日');
  assert.ok(preplan.stages[0]!.body.every(([, text]) => !text.startsWith('1-1 NIGHT')));
});

test('DP segmenter preserves all dialogue text and splits long sequences cleanly', () => {
  const script = [
    '1-1 客厅 内 夜',
    '人物：甲、乙',
    '甲：第一句话很长很长，需要测试分段逻辑是否完整保留全部文字内容。',
    '乙：回应甲的提问，确认问答对尽量不被切断。'
  ];
  const preplan = runBlockingPreplan(script, { lead: '甲', main: ['甲', '乙'] });
  const groups = segmentSceneWithDP(preplan.stages, 8);
  assert.ok(groups.length >= 1);
  const stripSpeaker = (text: string) => text.replace(/^△?[^\s△▲：:]{1,30}[：:]/, '');
  const combined = groups.flatMap((g) => g.units.map((u) => stripSpeaker(u.text))).join('');
  assert.equal(combined, preplan.stages[0]!.body.map(([, t]) => stripSpeaker(t)).join(''));
  assert.ok(estimateLineSeconds('甲：你好') > 0);
  // Rhythm rules: every shot is 1.5–5s, at most 1 action + 1 dialogue, dialogue lines ≤ 18 chars.
  for (const group of groups) {
    assert.ok(group.estimatedSeconds <= 5, `shot too long: ${group.estimatedSeconds}s`);
    assert.ok(group.estimatedSeconds >= 1.5 || group.units.length > 1);
    const dialogues = group.units.filter((u) => /^[^△▲：:]{1,30}[：:]/.test(u.text));
    const actions = group.units.filter((u) => !/^[^△▲：:]{1,30}[：:]/.test(u.text));
    assert.ok(dialogues.length <= 1, 'at most one dialogue line per shot');
    assert.ok(actions.length <= 1, 'at most one action line per shot');
    for (const dialogue of dialogues) {
      assert.ok(Array.from(stripSpeaker(dialogue.text).replace(/[\s\p{P}△▲]/gu, '')).length <= 18);
    }
  }
});
