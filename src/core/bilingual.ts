const CJK_RE = /[\u3400-\u9fff]/;

export function containsCjk(text: string): boolean {
  return CJK_RE.test(text);
}

export function isDialogueText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (/^[△▲【[]/.test(trimmed)) return false;
  return /^[^：:]{1,60}[：:]\s*\S/.test(trimmed);
}

/**
 * Splits bilingual script lines into primary (usually Chinese) lines and
 * line-number keyed translations. A translation line is an English-only line
 * directly following a CJK line (e.g. "GRAY (O.S.): ..." after "格雷VO：...").
 */
export function splitBilingualPairs(lines: Array<[number, string]>): {
  primary: Array<[number, string]>;
  translations: Map<number, string>;
  translationLineNumbers: Set<number>;
} {
  const primary: Array<[number, string]> = [];
  const translations = new Map<number, string>();
  const translationLineNumbers = new Set<number>();

  for (let i = 0; i < lines.length; i++) {
    const entry = lines[i]!;
    const next = lines[i + 1];
    if (
      next &&
      containsCjk(entry[1]) &&
      next[0] === entry[0] + 1 &&
      next[1].trim().length > 0 &&
      !containsCjk(next[1])
    ) {
      primary.push(entry);
      translations.set(entry[0], next[1]);
      translationLineNumbers.add(next[0]);
      i++;
      continue;
    }
    primary.push(entry);
  }

  return { primary, translations, translationLineNumbers };
}

function normalizeVoiceTag(raw: string, fallbackChineseSpeaker?: string): string {
  const en = raw.toUpperCase();
  if (/V\.?O/.test(en)) return 'V.O.';
  if (/O\.?S/.test(en)) return 'O.S.';
  if (fallbackChineseSpeaker) {
    const zh = fallbackChineseSpeaker.toUpperCase();
    if (/VO/.test(zh)) return 'V.O.';
    if (/OS/.test(zh)) return 'O.S.';
  }
  return '';
}

const ENGLISH_TONE_MAP: Array<[RegExp, string]> = [
  [/\blow\b/i, '低沉'],
  [/\bbreathy\b/i, '气声'],
  [/\bflat\b/i, '尾音平直'],
  [/\bslow(?:ly)?\b/i, '语速慢'],
  [/\bfast\b|\bquick(?:ly)?\b/i, '语速快'],
  [/\bwhisper(?:ing)?\b/i, '低语'],
  [/\bsoft(?:ly)?\b/i, '轻柔'],
  [/\bcold(?:ly)?\b/i, '冷峻'],
  [/\bangry\b|\banger\b/i, '愤怒'],
  [/\bproud(?:ly)?\b/i, '高傲'],
  [/\bmock(?:ing)?\b/i, '嘲讽'],
  [/\bsarcastic\b/i, '讥讽'],
  [/\blaugh(?:ing)?\b/i, '带笑'],
  [/\bover the loudspeaker\b/i, '扩音'],
  [/\bholding back\b/i, '压着火'],
  [/\bshaking\b|\btrembl/i, '颤抖']
];

function translateEnglishTone(rawParen: string): string {
  const parts: string[] = [];
  for (const [pattern, zh] of ENGLISH_TONE_MAP) {
    if (pattern.test(rawParen)) parts.push(zh);
  }
  if (/with a flat ending/i.test(rawParen) && !parts.includes('尾音平直')) parts.push('尾音平直');
  return [...new Set(parts)].join('、');
}

function inferHeuristicTone(utterance: string): string {
  const hasExcl = /!/.test(utterance);
  const hasQ = /\?/.test(utterance);
  const hasEllipsis = /\.\.\.|…/.test(utterance);
  if (hasExcl && hasQ) return '语速快，情绪激动';
  if (hasExcl) return '语气强烈';
  if (hasQ) return '语调上扬';
  if (hasEllipsis) return '语速放慢，尾音停顿';
  const words = utterance
    .replace(/[^A-Za-z'\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length > 0 && words.length <= 3) return '简短有力';
  return '语速平稳';
}

function extractChineseTone(zhLine?: string): string {
  if (!zhLine) return '';
  const trimmed = zhLine.trim();
  const match = /^([^（(：:]+?)(?:[（(]([^）)]+)[）)])?\s*[：:]/.exec(trimmed);
  if (match && match[2]) return match[2].replace(/\s+/g, '、').trim();
  return '';
}

function stripQuotes(text: string): string {
  let s = text.trim();
  while (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith('“') && s.endsWith('”')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

/**
 * Formats an English dialogue line for the overseas realistic template:
 * `SPEAKER (O.S.): "English speech"（语速快，压低）`
 * Tone descriptors come from the Chinese performance parenthetical when present,
 * then from English direction words, then from punctuation heuristics.
 */
function parseChineseSpeaker(zhLine?: string): { speaker: string; tag: string } {
  if (!zhLine) return { speaker: '', tag: '' };
  const m = /^([^（(：:]+?)(?:[（(]([^）)]+)[）)])?\s*[：:]/.exec(zhLine.trim());
  if (!m) return { speaker: '', tag: '' };
  let raw = (m[1] ?? '').trim();
  let tag = '';
  const voice = /(V\.?O\.?|O\.?S\.?|画外音?|心声|旁白)$/i.exec(raw);
  if (voice) {
    const v = voice[1]!.toUpperCase();
    if (/V\.?O/.test(v)) tag = 'VO';
    else tag = 'OS';
    raw = raw.slice(0, raw.length - voice[0].length).trim();
  }
  return { speaker: raw, tag };
}

/**
 * Faithful script-style English dialogue line for the overseas template:
 * `△格雷OS（低沉、气声）： English speech`
 * The Chinese character name is kept so it matches the @图 reference guide;
 * OS/VO is kept explicit and must be spoken off-screen without lip movement.
 */
export function formatOverseasScriptDialogue(enLine: string, zhLine?: string): string {
  const trimmed = enLine.trim();
  const match = /^([^(:：]+?)(?:\s*\(([^)]*)\))?\s*[:：]\s*(.+)$/.exec(trimmed);
  const zh = parseChineseSpeaker(zhLine);
  if (!match) return zhLine ? zhLine.trim() : trimmed;
  const enSpeaker = match[1]!.trim();
  const paren = match[2] ?? '';
  const utterance = stripQuotes(match[3]!.trim());
  const enTag = normalizeVoiceTag(paren, `${zh.speaker}${zh.tag}`);
  let tag = zh.tag;
  if (!tag && enTag) tag = enTag === 'V.O.' ? 'VO' : 'OS';
  const speaker = zh.speaker || enSpeaker;
  const zhTone = extractChineseTone(zhLine);
  const enTone = zhTone ? '' : translateEnglishTone(paren);
  const tone = zhTone || enTone || inferHeuristicTone(utterance);
  return `△${speaker}${tag}${tone ? `（${tone}）` : ''}： ${utterance}`;
}

export function formatEnglishDialogue(enLine: string, zhLine?: string): string {
  const trimmed = enLine.trim();
  const match = /^([^(:：]+?)(?:\s*\(([^)]*)\))?\s*[:：]\s*(.+)$/.exec(trimmed);
  if (!match) {
    return trimmed;
  }
  const speaker = match[1]!.trim();
  const paren = match[2] ?? '';
  const utteranceRaw = match[3]!.trim();
  const utterance = stripQuotes(utteranceRaw);

  const zhSpeaker = zhLine ? (/^([^（(：:]+)/.exec(zhLine.trim())?.[1] ?? '') : '';
  const voiceTag = normalizeVoiceTag(paren, zhSpeaker);
  const zhTone = extractChineseTone(zhLine);
  const enTone = zhTone ? '' : translateEnglishTone(paren);
  const tone = zhTone || enTone || inferHeuristicTone(utterance);

  const speakerPart = voiceTag ? `${speaker} (${voiceTag})` : speaker;
  return `${speakerPart}: "${utterance}"${tone ? `（${tone}）` : ''}`;
}
