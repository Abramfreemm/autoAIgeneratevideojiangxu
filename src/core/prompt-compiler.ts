import type { ActorPosition, PromptTemplate, ResolvedReference, ScriptBeat } from '../shared/types.ts';
import { isDialogueText } from './bilingual.ts';
import {
  chooseShotSize,
  CN_TEMPLATE_ID,
  CN_TEMPLATE_VERSION,
  countScriptContentChars,
  RHYTHM,
  templatePace,
  type CameraMove,
  type ShotSize
} from './rhythm.ts';

function toChineseNumeral(n: number): string {
  const digits = '零一二三四五六七八九';
  if (n < 10) return digits[n] ?? String(n);
  if (n < 100) {
    const tens = Math.floor(n / 10);
    const ones = n % 10;
    return `${tens >= 2 ? digits[tens] : ''}十${ones ? digits[ones] : ''}`;
  }
  return String(n);
}

function resolveReferenceTagMode(template: PromptTemplate, modelCode: string): 'at_figure' | 'at_image' | 'cn' {
  if (template.referenceSyntax === '@图') return 'at_figure';
  if (template.referenceSyntax === '@图片') return 'at_image';
  return usesAtImageSyntax(modelCode) ? 'at_image' : 'cn';
}

function describeReference(ref: ResolvedReference, index1Based: number, mode: 'at_figure' | 'at_image' | 'cn'): string {
  const tag =
    mode === 'at_figure'
      ? `@图${index1Based}`
      : mode === 'at_image'
        ? `@图片${index1Based}`
        : `图${toChineseNumeral(index1Based)}`;
  if (ref.kind === 'character') {
    const insert = ref.slotKey.match(/（闪回(\d+)）$/)?.[1];
    if (insert) return `${tag}仅用于闪回${insert}（闪切${insert}）中的${ref.name}，不作为现实场景入画依据`;
    return `${tag}为${ref.name}人物形象参考${ref.state ? `（${ref.state}）` : ''}`;
  }
  if (ref.kind === 'scene') {
    return `${tag}为${ref.name}场景参考`;
  }
  if (ref.kind === 'tail_frame') {
    return `${tag}为前段尾帧，仅供本段开场站位、视线与动作衔接`;
  }
  if (ref.kind === 'blocking_plate') {
    return `${tag}为站位净图，仅参考空间关系，忽略白模外观`;
  }
  if (ref.kind === 'item') {
    return `${tag}为${ref.name}物品参考`;
  }
  return `${tag}为${ref.name}画面参考`;
}

function cleanActionText(text: string): string {
  return text
    .replace(/^[△▲\s]+/, '')
    .replace(/^【[^】]+】\s*/, '')
    .trim();
}

function inferShotSizeAndCamera(
  cue: string,
  action: string,
  dialogue: string
): { size: ShotSize; detail?: string; camera: CameraMove } {
  const text = `${cue} ${action} ${dialogue}`;
  if (/(?:特写|细节)/.test(cue) || /手指|指节|手部/.test(action)) {
    return {
      size: '特写',
      detail: /手|指/.test(action) ? '手部' : undefined,
      camera: '固定镜头'
    };
  }
  if (/手持跟拍|镜头跟随|跟移|轻微跟/.test(cue) || /(?:奔跑|穿过|推开|冲|追|逃|转身离开|踉跄)/.test(action)) {
    return { size: '中景', camera: '轻微跟' };
  }
  if (/低角度|仰拍/.test(text) || /(?:高台|抬头|仰头|走上)/.test(action)) {
    return { size: '中近景', camera: '极慢推' };
  }
  if (dialogue) {
    return { size: '近景', camera: '固定镜头' };
  }
  return { size: '中景', camera: '固定镜头' };
}

/**
 * Formats the selected beats into the shot-list layout used by the overseas
 * realistic template:
 *   1  近景  手持跟拍  中文动作描述  JULIAN: "English line"（语气描述）
 */
export function formatOverseasShotTable(beats: ScriptBeat[]): string {
  interface Row {
    action: string;
    dialogue: string;
    cue: string;
  }
  const rows: Row[] = [];
  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i]!;
    if (isDialogueText(beat.text)) {
      rows.push({ action: '', dialogue: beat.text.trim(), cue: beat.cue });
      continue;
    }
    const next = beats[i + 1];
    if (next && isDialogueText(next.text)) {
      rows.push({
        action: cleanActionText(beat.text),
        dialogue: next.text.trim(),
        cue: `${beat.cue} ${next.cue}`.trim()
      });
      i++;
      continue;
    }
    rows.push({ action: cleanActionText(beat.text), dialogue: '无', cue: beat.cue });
  }
  const sizeHistory: ShotSize[] = [];
  return rows
    .map((row, idx) => {
      const inferred = inferShotSizeAndCamera(row.cue, row.action, row.dialogue === '无' ? '' : row.dialogue);
      const size = chooseShotSize(inferred.size, sizeHistory);
      sizeHistory.push(size);
      const sizeLabel = inferred.detail ? `${size}（${inferred.detail}）` : size;
      return `${idx + 1}\t${sizeLabel}\t${inferred.camera}\t${row.action || '—'}\t${row.dialogue || '无'}`;
    })
    .join('\n');
}

export function formatAxisSummary(positions: Record<string, ActorPosition>): string {
  const entries = Object.entries(positions);
  if (entries.length === 0) return '';
  return entries.map(([name, pos]) => `${name}（${pos.x}，${pos.y}）${pos.pose}`).join('、');
}

export interface CompilePromptInput {
  mode: 'workbench' | 'flexible';
  template: PromptTemplate;
  modelCode: string;
  heading: string;
  duration: number;
  references: ResolvedReference[];
  positions: Record<string, ActorPosition>;
  voiceOnly: string[];
  source: string;
  beats: ScriptBeat[];
  hasPreviousInScene: boolean;
  customStyle?: string;
}

export interface CompiledPromptOutput {
  prefix: string;
  direction: string;
  prompt: string;
  axisSummary: string;
}

export function usesAtImageSyntax(modelCode: string): boolean {
  return /^lingmeng-(?:v-)?mv-/i.test(modelCode);
}

export function compileShotPrompt(input: CompilePromptInput): CompiledPromptOutput {
  const tagMode = resolveReferenceTagMode(input.template, input.modelCode);
  const refGuide =
    input.references.length > 0
      ? input.references.map((r, i) => describeReference(r, i + 1, tagMode)).join('，') + '。'
      : '';

  const axisSummary = formatAxisSummary(input.positions);
  const voiceLine = input.voiceOnly.length > 0 ? `仅声不入画：${input.voiceOnly.join('、')}。` : '';
  const contentChars = countScriptContentChars(input.beats.map((b) => b.text).join('\n') || input.source);
  const pace = templatePace(input.template);
  // Domestic v5+ owns its full prefix body (红果女频短剧分镜): do not append the
  // old rhythm paragraph, which would contradict its 3-second sub-shot rule.
  const rhythmLine =
    input.template.id === CN_TEMPLATE_ID && input.template.version >= CN_TEMPLATE_VERSION
      ? ''
      : `本镜节奏：整段 ${input.duration} 秒对应原文约 ${contentChars} 字（${pace.hint}）；自然发音、清晰吐字，按标点和语义自然换气停顿；${input.template.id === 'realistic-cn-vertical' && input.template.version >= 4 ? '13 字/秒是上限不是目标，不要为赶切点提速或吞字，情绪重的对白放慢并留反应时间。' : '不要为赶时长吞字或连读，情绪重的台词可放慢并留反应时间。'}视频内请按节奏规则拆成 1.5–5 秒小镜头（平均 3–4 秒，每个小镜头 1 个主要动作 + 最多 1 句台词，不连续 3 个同景别，运镜只用固定/极慢推/轻微跟），不补空镜、不慢放、不长静止。`;

  if (input.mode === 'workbench') {
    const isOverseasTable = input.template.promptLayout === 'overseas-shot-table';
    const prefixParts = [
      input.template.body.trim(),
      '',
      refGuide,
      !isOverseasTable && axisSummary && !input.hasPreviousInScene
        ? `开场站位（米，右为正X，纵深为正Y）：${axisSummary}。`
        : '',
      voiceLine,
      rhythmLine
    ].filter((line, idx) => idx === 1 || Boolean(line));

    const prefix = prefixParts
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const direction = isOverseasTable
      ? formatOverseasShotTable(input.beats) || input.source.trim()
      : input.source.trim();
    return {
      prefix,
      direction,
      prompt: `${prefix}\n${direction}`,
      axisSummary
    };
  }

  // Flexible mode: supports AI beat-by-beat direction refinement
  const styleLine =
    (input.customStyle?.trim() || input.template.body.trim()) + ` ${input.heading}，${input.duration}秒。`;
  const continuityLine = input.hasPreviousInScene ? '接前段末态，保持持物、视线方向和轴线。' : '先建立空间关系。';

  const prefix = [
    refGuide,
    styleLine,
    rhythmLine,
    axisSummary ? `固定站位（米，右为正X，纵深为正Y）：${axisSummary}。` : '',
    voiceLine,
    continuityLine
  ]
    .filter(Boolean)
    .join('\n');

  const direction =
    input.beats
      .map((b, idx) => {
        const end = idx === input.beats.length - 1 ? input.duration : b.endSec;
        return `${b.startSec}–${end}s ${b.cue}。${b.text}`;
      })
      .join('\n') + '\n保留对白原句与环境声，角色造型不变，不增人，不叠字幕和水印。';

  return {
    prefix,
    direction,
    prompt: `${prefix}\n${direction}`,
    axisSummary
  };
}
