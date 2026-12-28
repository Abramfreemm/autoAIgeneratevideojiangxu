import type { BlockingStageState, ScriptBeat } from '../shared/types.ts';
import { RHYTHM, chooseShotSize, countContentChars, templatePace, type CameraMove, type ShotSize } from './rhythm.ts';

export interface SceneUnit {
  line: number;
  text: string;
  stage: BlockingStageState;
  cost: number;
}

export interface SegmentedGroup {
  units: SceneUnit[];
  beats: ScriptBeat[];
  estimatedSeconds: number;
}

const DIALOGUE_RE = /^△?([^\s△▲【：:][^△▲【：:]{0,39})[：:](.+)$/;

/**
 * Duration of one script line: content characters at the template's reading
 * pace plus a small pause per line. Speaker names and punctuation do not count.
 * No upper clamp: a long line contributes its real duration to the segment.
 */
export function estimateLineSeconds(text: string, charsPerSecond: number = RHYTHM.charsPerSecond): number {
  const round = (value: number) => Math.max(0.5, Number(value.toFixed(2)));
  const match = DIALOGUE_RE.exec(text);
  if (match) {
    const rawContent = (match[2] ?? '').replace(/（[^）]*）|\([^)]*\)/g, '');
    const isLatin = /[A-Za-z]/.test(rawContent) && !/[\u3400-\u9fff]/.test(rawContent);
    if (isLatin) {
      const words = rawContent
        .replace(/[^A-Za-z'\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      return round(words / 2.6 + RHYTHM.linePauseSeconds);
    }
    return round(countContentChars(rawContent) / charsPerSecond + RHYTHM.linePauseSeconds);
  }
  return round(countContentChars(text) / charsPerSecond + RHYTHM.linePauseSeconds);
}

/**
 * Keep the original script line verbatim. Only a single line longer than the
 * whole segment limit is split at punctuation, without rewriting its text.
 */
function splitForCap(text: string, capSeconds: number, charsPerSecond: number): string[] {
  if (estimateLineSeconds(text, charsPerSecond) <= capSeconds) return [text];
  const pieces = text.split(/(?<=[，。？！；、…])/).filter((piece) => piece.length > 0);
  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces.length ? pieces : [text]) {
    if (current && estimateLineSeconds(current + piece, charsPerSecond) > capSeconds) {
      chunks.push(current);
      current = '';
    }
    current += piece;
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [text];
}

function classifyBeat(text: string): { size: ShotSize; camera: CameraMove; suffix: string } {
  const match = DIALOGUE_RE.exec(text);
  if (match) {
    return /V\.?O|O\.?S|画外|旁白|心声/i.test(match[1] ?? '')
      ? { size: '中近景', camera: '固定镜头', suffix: '画外声，镜内人不代说' }
      : { size: '近景', camera: '固定镜头', suffix: '说完即切' };
  }
  if (/信封|照片|屏幕|字迹|钥匙|手机|戒指|手指|牛奶|面包|合同|葛根|米饭|油渣|米袋/.test(text)) {
    return { size: '特写', camera: '固定镜头', suffix: '动作结果可辨即切' };
  }
  if (/跑|走|进门|离开|转身|冲|抱起|掀开|拎起/.test(text)) {
    return { size: '中景', camera: '轻微跟', suffix: '交代动作方向与落点即切' };
  }
  return { size: '中景', camera: '极慢推', suffix: '一个动作即切' };
}

function buildBeats(units: SceneUnit[], sizeHistory: ShotSize[]): ScriptBeat[] {
  const beats: ScriptBeat[] = [];
  let cursor = 0;
  for (const unit of units) {
    const startSec = Number(cursor.toFixed(1));
    cursor += unit.cost;
    const endSec = Number(cursor.toFixed(1));
    const { size, camera, suffix } = classifyBeat(unit.text);
    const chosen = chooseShotSize(size, sizeHistory);
    sizeHistory.push(chosen);
    const long =
      unit.cost > RHYTHM.maxSubShotSeconds ? `；本行约 ${unit.cost.toFixed(1)} 秒，镜内按 1.5–5 秒拆成多个小镜头` : '';
    beats.push({
      line: unit.line,
      startSec,
      endSec,
      cue: `${chosen}，${camera}，${suffix}${long}`,
      text: unit.text
    });
  }
  return beats;
}

/**
 * Dynamic-programming scene segmenter for generated segments:
 * groups complete script lines into segments whose estimated duration follows
 * the selected template's characters-per-second target. Segments are kept whole
 * up to the cap (the template segment limit or the model limit); cuts prefer natural
 * boundaries before a new action line, and question/answer pairs stay together.
 * The source text is never rewritten, and intra-segment sub-shot rhythm (1.5–5s
 * cuts, one action + one dialogue per sub-shot) is left to the AI prompt.
 */
export function segmentSceneWithDP(
  states: BlockingStageState[],
  maxEffectiveSeconds: number,
  template?: { id: string; version: number }
): SegmentedGroup[] {
  const cap = Math.max(RHYTHM.minSubShotSeconds, maxEffectiveSeconds);
  const charsPerSecond = templatePace(template).charsPerSecond;
  const rawUnits: Array<{ line: number; text: string; stage: BlockingStageState }> = [];
  for (const stage of states) {
    for (const [line, text] of stage.body) {
      rawUnits.push({ line, text, stage });
    }
  }

  const units: SceneUnit[] = [];
  for (const unit of rawUnits) {
    for (const text of splitForCap(unit.text, cap, charsPerSecond)) {
      units.push({ ...unit, text, cost: estimateLineSeconds(text, charsPerSecond) });
    }
  }

  if (units.length === 0) return [];

  interface DpState {
    score: number;
    end: number;
    seconds: number;
  }

  const dp: Array<DpState | undefined> = new Array(units.length + 1);
  dp[units.length] = { score: 0, end: units.length, seconds: 0 };

  for (let i = units.length - 1; i >= 0; i--) {
    let total = 0;
    for (let j = i; j < units.length; j++) {
      const unit = units[j]!;
      total += unit.cost;
      if (total > cap && j > i) break;

      const edge = unit.text;
      const next = units[j + 1]?.text ?? '';
      const isLast = j === units.length - 1;

      const questionCutPenalty = isLast ? 0 : /[？?]$/.test(edge) ? 80 : /^[△▲]/.test(edge) ? 0 : 8;
      const nextQuestionBonus = /[？?]$/.test(next) ? 5 : 0;
      const nextActionBonus = /^[△▲]/.test(next) ? 6 : 0;
      const slackPenalty = (cap - total) ** 2 / 80;

      const score =
        (dp[j + 1]?.score ?? 0) + 1000 + slackPenalty - nextQuestionBonus - nextActionBonus + questionCutPenalty;

      if (!dp[i] || dp[i]!.score > score) {
        dp[i] = { score, end: j + 1, seconds: Number(total.toFixed(1)) };
      }
    }
  }

  const groups: SegmentedGroup[] = [];
  const sizeHistory: ShotSize[] = [];
  for (let i = 0; i < units.length;) {
    const step = dp[i]!;
    const slice = units.slice(i, step.end);
    groups.push({
      units: slice,
      beats: buildBeats(slice, sizeHistory),
      estimatedSeconds: step.seconds
    });
    i = step.end;
  }

  return groups;
}
