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
const ACTION_LINE = /^[△▲]/;

/** △/▲ is action; every other script body line is dialogue. */
export function isActionLine(text: string): boolean {
  return ACTION_LINE.test(text.trim());
}

function dialogueSpeaker(text: string): string {
  const match = DIALOGUE_RE.exec(text);
  if (!match) return '';
  return (match[1] ?? '').replace(/（[^）]*）|\([^)]*\)/g, '').trim();
}

function spokenContent(text: string): string {
  const match = DIALOGUE_RE.exec(text);
  return (match ? (match[2] ?? '') : text).replace(/（[^）]*）|\([^)]*\)/g, '').trim();
}

/** Count audible syllables: CJK characters, digits and Latin vowel groups. */
export function countSpokenSyllables(text: string): number {
  let count = 0;
  const cjk = text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  count += cjk;
  const rest = text.replace(/[\u3400-\u9fff]/g, ' ');
  for (const token of rest.match(/[A-Za-z0-9]+/g) ?? []) {
    if (/^\d+$/.test(token)) count += token.length;
    else count += Math.max(1, token.toLowerCase().match(/[aeiouy]+/g)?.length ?? 1);
  }
  return count;
}

function dialoguePause(content: string): number {
  const trimmed = content.trim();
  if (/(?:…|\.{3,})$/.test(trimmed)) return RHYTHM.ellipsisPauseSeconds;
  if (/[。！？!?]$/.test(trimmed)) return RHYTHM.sentencePauseSeconds;
  if (/[，,、；;：:]$/.test(trimmed)) return RHYTHM.clausePauseSeconds;
  return RHYTHM.clausePauseSeconds;
}

const EMOTIONAL_CUE = /(?:^|[\s（(])(?:VO|O\.S|OS|画外|心声|旁白|哭腔|哽咽|怒吼|喊|低声|颤抖|激动|愤怒|喘|笑)/i;
const EMOTIONAL_PAREN = /[（(][^）)]*(?:哭|哽咽|怒|吼|喊|颤|喘|激动|伤心|绝望|笑|低声)[^）)]*[）)]/;

/**
 * Per-sentence dialogue budget: syllables / net rate + in-window pause,
 * rounded up to 0.1s. This is the v6 rule; legacy callers keep the old
 * character-based estimator below.
 */
export function dialogueTiming(
  text: string,
  syllablesPerSecond: number = RHYTHM.speechSyllablesPerSecond
): { seconds: number; syllables: number; speaker: string; pause: number; rate: number } {
  const content = spokenContent(text);
  const syllables = Math.max(1, countSpokenSyllables(content));
  const emotional = EMOTIONAL_CUE.test(text) || EMOTIONAL_PAREN.test(text);
  const rate = emotional ? RHYTHM.emotionalSyllablesPerSecond : syllablesPerSecond;
  const pause = dialoguePause(content);
  const seconds = Math.ceil((syllables / rate + pause) * 10 - 1e-9) / 10;
  return { seconds, syllables, speaker: dialogueSpeaker(text), pause, rate };
}

export function estimateDialogueSeconds(
  text: string,
  syllablesPerSecond: number = RHYTHM.speechSyllablesPerSecond
): number {
  return dialogueTiming(text, syllablesPerSecond).seconds;
}

const ACTION_VERB =
  /走|跑|转身|转看|看|望|推开|拉开|拿起|放下|递|接|坐|站|起|躺|摇头|点头|伸手|抓|握|松|打开|关|举|扔|拉|抱|扶|退|进|出|穿|脱|擦|拿|端|倒|喝|吃|写|指|笑|哭|迈|跨|躲|闪|摔|撞|跪|蹲|俯身|抬头|低头|回头|眨眼|皱眉/g;

/** Action lines are timed by action beats/clauses, not by character count. */
export function estimateActionSeconds(text: string): number {
  const body = text.replace(/^[△▲\s]+/, '').trim();
  if (!body) return 0.5;
  const clauses = body.split(/[，,、；;。]|然后|随后|接着|再(?=[\u4e00-\u9fff])/).filter((part) => part.trim());
  const verbs = body.match(ACTION_VERB)?.length ?? 0;
  const extraVerbs = Math.max(0, verbs - Math.max(1, clauses.length));
  const base = 0.4 + 0.45 * Math.max(1, clauses.length) + 0.15 * extraVerbs;
  const lengthHint = Math.min(2, countContentChars(body) / 30);
  return Math.min(RHYTHM.maxActionSeconds, Math.max(0.5, Math.ceil(Math.max(base, 0.5 + lengthHint) * 10) / 10));
}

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

function classifyBeat(text: string, modern = false): { size: ShotSize; camera: CameraMove; suffix: string } {
  if (modern) {
    if (!isActionLine(text)) {
      return /V\.?O|O\.?S|画外|旁白|心声/i.test(text)
        ? { size: '中近景', camera: '固定镜头', suffix: '画外声，镜内人不代说' }
        : { size: '近景', camera: '固定镜头', suffix: '按自然语速说完，不在句中硬切' };
    }
    if (/信封|照片|屏幕|字迹|钥匙|手机|戒指|手指|牛奶|面包|合同|葛根|米饭|油渣|米袋/.test(text)) {
      return { size: '特写', camera: '固定镜头', suffix: '信息可辨即切' };
    }
    if (/跑|走|进门|离开|转身|冲|抱起|掀开|拎起/.test(text)) {
      return { size: '中景', camera: '轻微跟', suffix: '动作准备→执行→结果，落稳即切' };
    }
    return { size: '中景', camera: '固定镜头', suffix: '动作准备→执行→结果，落稳即切' };
  }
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

function buildBeats(units: SceneUnit[], sizeHistory: ShotSize[], modern = false): ScriptBeat[] {
  const beats: ScriptBeat[] = [];
  let cursor = 0;
  for (const unit of units) {
    const startSec = Number(cursor.toFixed(1));
    cursor += unit.cost;
    const endSec = Number(cursor.toFixed(1));
    const { size, camera, suffix } = classifyBeat(unit.text, modern);
    const chosen = chooseShotSize(size, sizeHistory);
    sizeHistory.push(chosen);
    const long =
      unit.cost > RHYTHM.maxSubShotSeconds
        ? modern
          ? `；本行约 ${unit.cost.toFixed(1)} 秒，按台词意群或动作落点分镜，不强制镜长`
          : `；本行约 ${unit.cost.toFixed(1)} 秒，镜内按 1.5–5 秒拆成多个小镜头`
        : '';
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
  const pace = templatePace(template);
  const modern = 'syllablesPerSecond' in pace;
  const charsPerSecond = 'charsPerSecond' in pace ? pace.charsPerSecond : RHYTHM.charsPerSecond;
  const rawUnits: Array<{ line: number; text: string; stage: BlockingStageState }> = [];
  for (const stage of states) {
    for (const [line, text] of stage.body) {
      rawUnits.push({ line, text, stage });
    }
  }

  const units: SceneUnit[] = [];
  if (modern) {
    let previousSpeaker = '';
    let previousPause = 0;
    for (const unit of rawUnits) {
      const text = unit.text.trim();
      if (!text) continue;
      if (isActionLine(text)) {
        units.push({ ...unit, text, cost: estimateActionSeconds(text) });
        previousSpeaker = '';
        previousPause = 0;
        continue;
      }
      const timing = dialogueTiming(text, pace.syllablesPerSecond);
      const transition =
        previousSpeaker && timing.speaker && previousSpeaker !== timing.speaker
          ? Math.max(0, RHYTHM.speakerChangePauseSeconds - previousPause)
          : 0;
      units.push({ ...unit, text, cost: Number((timing.seconds + transition).toFixed(1)) });
      previousSpeaker = timing.speaker;
      previousPause = timing.pause;
    }
  } else {
    for (const unit of rawUnits) {
      for (const text of splitForCap(unit.text, cap, charsPerSecond)) {
        units.push({ ...unit, text, cost: estimateLineSeconds(text, charsPerSecond) });
      }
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

      const slackPenalty = (cap - total) ** 2 / 80;
      let boundary = 0;
      if (modern) {
        const action = isActionLine(edge);
        const nextAction = isActionLine(next);
        const midSentence = !isLast && !action && /[，,、；;：:]$/.test(edge) ? 500 : 0;
        const questionCut = !isLast && !action && /[？?]$/.test(edge) ? 300 : 0;
        const actionSettled = action && next && !nextAction ? 4 : 0;
        const nextActionBonus = nextAction ? 2 : 0;
        boundary = midSentence + questionCut - actionSettled - nextActionBonus;
      } else {
        const questionCutPenalty = isLast ? 0 : /[？?]$/.test(edge) ? 80 : /^[△▲]/.test(edge) ? 0 : 8;
        const nextQuestionBonus = /[？?]$/.test(next) ? 5 : 0;
        const nextActionBonus = /^[△▲]/.test(next) ? 6 : 0;
        boundary = questionCutPenalty - nextQuestionBonus - nextActionBonus;
      }

      const score = (dp[j + 1]?.score ?? 0) + 1000 + slackPenalty + boundary;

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
      beats: buildBeats(slice, sizeHistory, modern),
      estimatedSeconds: step.seconds
    });
    i = step.end;
  }

  return groups;
}
