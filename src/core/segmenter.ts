import type { BlockingStageState, ScriptBeat } from '../shared/types.ts';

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

export function estimateLineSeconds(text: string): number {
  const match = DIALOGUE_RE.exec(text);
  const rawContent = (match?.[2] ?? text).replace(/（[^）]*）|\([^)]*\)/g, '');
  if (match) {
    const speaker = match[1] ?? '';
    const isLatin =
      /[A-Za-z]/.test(rawContent) && !/[\u3400-\u9fff]/.test(rawContent);
    if (isLatin) {
      const words = rawContent
        .replace(/[^A-Za-z'\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      const sec = Math.max(1.5, words / 2.6 + 0.5);
      return Math.ceil(sec * 2) / 2;
    }
    const clean = rawContent.replace(/[\s\p{P}△▲]/gu, '');
    const charsPerSec = /旁白|V\.?O|O\.?S|画外/i.test(speaker) ? 4 : 4.5;
    return Math.ceil((clean.length / charsPerSec + 0.55) * 2) / 2;
  }
  const clean = rawContent.replace(/[\s\p{P}△▲]/gu, '');
  return Math.max(2, Math.ceil((clean.length / 7 + 1) * 2) / 2);
}

function inferBeatCue(text: string): string {
  const match = DIALOGUE_RE.exec(text);
  if (match) {
    return /V\.?O|O\.?S|画外|旁白|心声/i.test(match[1] ?? '')
      ? '画外声，镜内人不代说'
      : '近景，保留说话者口型与听者反应';
  }
  if (/信封|照片|屏幕|字迹|钥匙|手机|戒指|手指|牛奶|面包|合同/.test(text)) {
    return '跟随视线切至细节，让动作结果可辨';
  }
  if (/跑|走|进门|离开|转身|冲/.test(text)) {
    return '中全景跟移，交代移动方向和落点';
  }
  return '中景，动作后停留半拍';
}

function buildBeats(units: SceneUnit[]): ScriptBeat[] {
  const beats: ScriptBeat[] = [];
  let cursor = 0;
  for (const unit of units) {
    const startSec = Number(cursor.toFixed(1));
    cursor += unit.cost;
    const endSec = Number(cursor.toFixed(1));
    beats.push({
      line: unit.line,
      startSec,
      endSec,
      cue: inferBeatCue(unit.text),
      text: unit.text
    });
  }
  return beats;
}

/**
 * Dynamic-programming scene segmenter:
 * minimizes total cuts, penalizes splitting a question from its immediate answer,
 * and avoids overly unbalanced short tail segments.
 */
export function segmentSceneWithDP(
  states: BlockingStageState[],
  maxEffectiveSeconds: number
): SegmentedGroup[] {
  const rawUnits: Array<{ line: number; text: string; stage: BlockingStageState }> = [];
  for (const stage of states) {
    for (const [line, text] of stage.body) {
      rawUnits.push({ line, text, stage });
    }
  }

  const units: SceneUnit[] = [];
  for (const u of rawUnits) {
    const cost = estimateLineSeconds(u.text);
    if (cost <= maxEffectiveSeconds) {
      units.push({ ...u, cost });
      continue;
    }
    const speaker = /^[^△▲：:]{1,30}[：:]/.exec(u.text)?.[0] ?? '';
    let chunk = '';
    const pieces = u.text.slice(speaker.length).split(/(?<=[，。？！；、…])/);
    for (const piece of pieces) {
      if (chunk && estimateLineSeconds(speaker + chunk + piece) > maxEffectiveSeconds) {
        const text = speaker + chunk;
        units.push({ ...u, text, cost: estimateLineSeconds(text) });
        chunk = '';
      }
      chunk += piece;
    }
    if (chunk) {
      const text = speaker + chunk;
      units.push({ ...u, text, cost: estimateLineSeconds(text) });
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
      total += units[j]!.cost;
      if (total > maxEffectiveSeconds && j > i) break;

      const edge = units[j]!.text;
      const next = units[j + 1]?.text ?? '';
      const isLast = j === units.length - 1;

      const questionCutPenalty = isLast ? 0 : /[？?]$/.test(edge) ? 80 : /^[△▲]/.test(edge) ? 0 : 8;
      const nextQuestionBonus = /[？?]$/.test(next) ? 5 : 0;
      const slackPenalty = (maxEffectiveSeconds - total) ** 2 / 80;

      const score = (dp[j + 1]?.score ?? 0) + 1000 + slackPenalty - nextQuestionBonus + questionCutPenalty;

      if (!dp[i] || dp[i]!.score > score) {
        dp[i] = { score, end: j + 1, seconds: Number(total.toFixed(1)) };
      }
    }
  }

  const groups: SegmentedGroup[] = [];
  for (let i = 0; i < units.length; ) {
    const step = dp[i]!;
    const slice = units.slice(i, step.end);
    groups.push({
      units: slice,
      beats: buildBeats(slice),
      estimatedSeconds: step.seconds
    });
    i = step.end;
  }

  return groups;
}
