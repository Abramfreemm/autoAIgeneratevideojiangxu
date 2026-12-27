import type { BlockingStageState, ScriptBeat } from '../shared/types.ts';
import {
  RHYTHM,
  chooseShotSize,
  countContentChars,
  estimateSecondsByChars,
  type CameraMove,
  type ShotSize
} from './rhythm.ts';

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
 * Rhythm-based line duration: 12 characters per second, clamped to 1.5–5s per
 * shot. Speaker names and punctuation do not count as content.
 */
export function estimateLineSeconds(text: string): number {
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
      const sec = Math.max(RHYTHM.minShotSeconds, words / 2.6 + 0.5);
      return Math.min(RHYTHM.maxShotSeconds, Math.ceil(sec * 2) / 2);
    }
    return estimateSecondsByChars(rawContent);
  }
  return estimateSecondsByChars(text);
}

function splitPieces(text: string): string[] {
  const pieces = text.split(/(?<=[，。？！；、…])/).filter((piece) => piece.length > 0);
  return pieces.length ? pieces : [text];
}

function hardSplit(text: string, size: number): string[] {
  const chars = Array.from(text);
  const out: string[] = [];
  for (let i = 0; i < chars.length; i += size) out.push(chars.slice(i, i + size).join(''));
  return out;
}

/** Split content into chunks of at most `targetChars`, allowing a single 12–18 char piece to stay whole. */
function chunkByChars(content: string, targetChars: number, maxChars: number): string[] {
  const chunks: string[] = [];
  let current = '';
  const flush = () => {
    if (current) chunks.push(current);
    current = '';
  };
  for (const piece of splitPieces(content)) {
    const chars = countContentChars(piece);
    if (chars === 0) {
      current += piece;
      continue;
    }
    if (chars > maxChars) {
      flush();
      for (const part of hardSplit(piece, targetChars)) chunks.push(part);
      continue;
    }
    if (current && countContentChars(current) + chars > targetChars) flush();
    current += piece;
  }
  flush();
  return chunks.length ? chunks : [content];
}

function chunkLatinContent(content: string, targetWords = 10, maxWords = 14): string[] {
  const words = content.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [content];
  const chunks: string[] = [];
  let current: string[] = [];
  for (const word of words) {
    const sentenceEnd = /[.!?]$/.test(word);
    if (current.length && (current.length >= targetWords || (current.length >= maxWords && !sentenceEnd))) {
      chunks.push(current.join(' '));
      current = [];
    }
    current.push(word);
    if (sentenceEnd && current.length >= targetWords) {
      chunks.push(current.join(' '));
      current = [];
    }
  }
  if (current.length) chunks.push(current.join(' '));
  return chunks;
}

/**
 * Split one script line into rhythm-sized units:
 * - dialogue longer than 18 characters (or English over the word limit) is split at punctuation,
 *   repeating the speaker prefix for each chunk;
 * - an action line is split when its estimated duration exceeds the shot cap.
 */
function splitForRhythm(text: string, maxEffectiveSeconds: number): string[] {
  const match = DIALOGUE_RE.exec(text);
  if (match) {
    const content = match[2] ?? '';
    const prefix = text.slice(0, text.length - content.length);
    const plain = content.replace(/（[^）]*）|\([^)]*\)/g, '');
    const isLatin = /[A-Za-z]/.test(plain) && !/[\u3400-\u9fff]/.test(plain);
    const chunks = isLatin
      ? chunkLatinContent(content)
      : chunkByChars(content, RHYTHM.targetDialogueChars, RHYTHM.maxDialogueChars);
    return chunks.length <= 1 ? [text] : chunks.map((chunk) => `${prefix}${chunk.trim()}`);
  }
  const maxChars = Math.max(
    RHYTHM.targetDialogueChars,
    Math.floor(Math.min(RHYTHM.maxShotSeconds, maxEffectiveSeconds) * RHYTHM.charsPerSecond)
  );
  if (estimateLineSeconds(text) <= Math.min(RHYTHM.maxShotSeconds, maxEffectiveSeconds)) return [text];
  const chunks = chunkByChars(text, Math.min(36, maxChars), maxChars);
  return chunks.length > 1 ? chunks : [text];
}

function classifyBeat(text: string): { size: ShotSize; camera: CameraMove; suffix: string } {
  const match = DIALOGUE_RE.exec(text);
  if (match) {
    return /V\.?O|O\.?S|画外|旁白|心声/i.test(match[1] ?? '')
      ? { size: '中近景', camera: '固定镜头', suffix: '画外声，镜内人不代说' }
      : { size: '近景', camera: '固定镜头', suffix: '说完即切' };
  }
  if (/信封|照片|屏幕|字迹|钥匙|手机|戒指|手指|牛奶|面包|合同/.test(text)) {
    return { size: '特写', camera: '固定镜头', suffix: '动作结果可辨即切' };
  }
  if (/跑|走|进门|离开|转身|冲/.test(text)) {
    return { size: '中景', camera: '轻微跟', suffix: '交代移动方向和落点即切' };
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
    beats.push({
      line: unit.line,
      startSec,
      endSec,
      cue: `${chosen}，${camera}，${suffix}`,
      text: unit.text
    });
  }
  return beats;
}

/**
 * Dynamic-programming scene segmenter with the directing rhythm rules:
 * each shot is 1.5–5s (never over 6s), contains at most 1 action line and 1
 * dialogue line, estimates content at 12 characters per second, and rotates
 * shot sizes so no three consecutive beats share the same size.
 */
export function segmentSceneWithDP(states: BlockingStageState[], maxEffectiveSeconds: number): SegmentedGroup[] {
  const cap = Math.max(RHYTHM.minShotSeconds, Math.min(maxEffectiveSeconds, RHYTHM.maxShotSeconds));
  const rawUnits: Array<{ line: number; text: string; stage: BlockingStageState }> = [];
  for (const stage of states) {
    for (const [line, text] of stage.body) {
      rawUnits.push({ line, text, stage });
    }
  }

  const units: SceneUnit[] = [];
  for (const unit of rawUnits) {
    for (const text of splitForRhythm(unit.text, cap)) {
      units.push({ ...unit, text, cost: estimateLineSeconds(text) });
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
    let dialogues = 0;
    let actions = 0;
    for (let j = i; j < units.length; j++) {
      const unit = units[j]!;
      total += unit.cost;
      if (total > cap && j > i) break;
      if (DIALOGUE_RE.test(unit.text)) dialogues++;
      else actions++;
      if (dialogues > RHYTHM.maxDialoguesPerShot || actions > RHYTHM.maxActionsPerShot) break;

      const edge = unit.text;
      const next = units[j + 1]?.text ?? '';
      const isLast = j === units.length - 1;

      const questionCutPenalty = isLast ? 0 : /[？?]$/.test(edge) ? 80 : /^[△▲]/.test(edge) ? 0 : 8;
      const nextQuestionBonus = /[？?]$/.test(next) ? 5 : 0;
      const slackPenalty = (Math.min(cap, RHYTHM.targetShotSeconds) - total) ** 2 / 80;

      const score = (dp[j + 1]?.score ?? 0) + 1000 + slackPenalty - nextQuestionBonus + questionCutPenalty;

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
