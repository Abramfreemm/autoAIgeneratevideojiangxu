import type { PromptTemplate } from '../shared/types.ts';

/**
 * Directing rhythm rules for Chinese short-drama videos.
 *
 * Two levels:
 * 1. Generated segments (镜头表 rows): faithful script text, duration follows the
 *    selected template's reading pace (plus a short pause per line).
 *    Whole scenes stay together until they exceed the template's segment limit.
 * 2. Sub-shots inside one generated video (AI analysis in the prompt): 1.5–5s each,
 *    1 main action + at most 1 dialogue line, no 3 identical shot sizes in a row,
 *    one camera move only.
 */
export const RHYTHM = {
  /** Baseline reading pace for overseas and legacy templates. */
  charsPerSecond: 12,
  /** Short breath/pause allowance per script line when estimating segment length. */
  linePauseSeconds: 0.25,
  /** Sub-shots inside a generated video: 1.5–5s (hard cap 6s). */
  minSubShotSeconds: 1.5,
  maxSubShotSeconds: 5,
  hardMaxSubShotSeconds: 6,
  targetSubShotSeconds: 4,
  /** Maximum length of one generated segment; also limited by the model. */
  maxSegmentSeconds: 26,
  maxSameShotSizeRun: 2,
  /** New speech/action rules (domestic template v6+). */
  speechSyllablesPerSecond: 4,
  emotionalSyllablesPerSecond: 3.6,
  speakerChangePauseSeconds: 0.4,
  sentencePauseSeconds: 0.3,
  clausePauseSeconds: 0.2,
  ellipsisPauseSeconds: 0.5,
  maxActionSeconds: 5
} as const;

export const CN_TEMPLATE_ID = 'realistic-cn-vertical';
/** Current built-in domestic template version. */
export const CN_TEMPLATE_VERSION = 6;
/** First version whose Chinese pace/timing follows the 10 chars/second target. */
export const CN_PACE_VERSION = 4;
const CN_TARGET = 10;
const CN_PACE = { charsPerSecond: CN_TARGET, segmentMaxSeconds: 32, hint: `8–13 字/秒，常态约 ${CN_TARGET} 字/秒` };
const CN_SPEECH_PACE = {
  syllablesPerSecond: RHYTHM.speechSyllablesPerSecond,
  segmentMaxSeconds: 42,
  hint: `按句音节计时：常态约 ${RHYTHM.speechSyllablesPerSecond} 音节/秒，情绪/心声 3.5–3.8；单段最长约 42 秒（最终受模型上限约束）`
};
const BASE_PACE = { charsPerSecond: RHYTHM.charsPerSecond, hint: `约 ${RHYTHM.charsPerSecond} 字/秒` };

/** The segment budget, shot prefix and setup hint must use the same rate. */
export function templatePace(template?: Pick<PromptTemplate, 'id' | 'version'>) {
  if (template?.id !== CN_TEMPLATE_ID) return BASE_PACE;
  if (template.version >= CN_TEMPLATE_VERSION) return CN_SPEECH_PACE;
  return template.version >= CN_PACE_VERSION ? CN_PACE : BASE_PACE;
}

export function templateSegmentCap(template?: Pick<PromptTemplate, 'id' | 'version'>): number {
  const pace = templatePace(template);
  return 'segmentMaxSeconds' in pace ? pace.segmentMaxSeconds : RHYTHM.maxSegmentSeconds;
}

export const SHOT_SIZES = ['特写', '近景', '中近景', '中景', '中全景'] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];
export type CameraMove = '固定镜头' | '极慢推' | '轻微跟';

const SUB_SHOT_RULES = [
  '- 单镜时长：1.5–5 秒（平均 3–4 秒），绝对禁止超过 6 秒；小镜头时长之和等于本段整段时长。',
  '- 一个小镜头只允许：1 个主要动作 + 最多 1 句台词。',
  '- 任意连续 2 秒内必须出现新信息（新动作、新表情、新反应、新道具或新台词）。',
  '- 禁止连续 3 个以上相同景别。',
  '- 全片使用正常实时速度，禁止无必要慢动作、长静止和空镜填充。',
  '- 运镜只允许一种：固定 / 极慢推 / 轻微跟，同一镜头内禁止多重运镜。'
];

/** Pace rules used only by the domestic realistic-human template v4+. */
export const CN_RHYTHM_PROMPT_RULES = [
  `【节奏硬性规则｜自然对白优先；以下“单镜”指本段生成视频内部的小镜头，整段时长按本段原文约 ${CN_TARGET} 字/秒自动计算】`,
  `- 中文对白、旁白及 OS/VO 语速：每秒 8–13 个汉字，常态约 ${CN_TARGET} 个字/秒；13 字/秒是上限，不是目标。按标点和语义自然换气、停顿，情绪重时放慢。`,
  '- 单句台词尽量控制在 12 字以内，最长不超过 18 字；长台词可以跨镜头连续说完，严禁改写、删减、吞字、连读或为了赶切点提速。',
  ...SUB_SHOT_RULES,
  '用动作、表情和反应镜头保持画面节奏；自然发音、清晰吐字，情绪重时放慢，禁播音腔机器朗读。'
].join('\n');

/** Legacy 12 chars/second rule block; retained for overseas template v3. */
export const RHYTHM_PROMPT_RULES = [
  '【节奏硬性规则｜优先保证信息密度高、不拖沓；以下“单镜”指本段生成视频内部的小镜头，整段时长由本段原文按约 12 字/秒自动计算】',
  '- 内容密度：平均每秒承载 11–13 个汉字（参考标准 10–15 字/秒）；目标时长（秒）≈ 总字数 ÷ 12。单句台词尽量控制在 12 字以内，最长不超过 18 字；超长台词在镜内拆成多个短镜头，但不得改写、删减或增添台词原文。',
  ...SUB_SHOT_RULES,
  '生成时优先保证节奏紧凑、信息密度高；任何会导致画面等待或拖沓的处理都必须避免。'
].join('\n');

/**
 * Hard rules for the domestic template v6+. The script format is explicit:
 * lines starting with △/▲ are action, every other line is dialogue.
 */
export const CN_SPEECH_HARD_RULES = [
  '【硬性规则｜时长、分组、台词与动作】',
  '- 剧本中以 △ 或 ▲ 开头的行是动作，其余行是台词/对白。动作按自然表演计时，不按字数；台词按完整句独立计时，不改写、不删减、不合并、不重复。',
  '- 台词计时：按实际发声音节计，常态普通话约 4 音节/秒，情绪、心声、旁白约 3.5–3.8 音节/秒；逗号/顿号约 0.2 秒、句号/问号/感叹号约 0.3 秒、省略号约 0.5 秒，换人约 0.4 秒；预算向上取到 0.1 秒。',
  '- 动作计时：重要动作按“准备→执行→结果”拆拍并按自然速度估时；可同步且身体资源不冲突的动作取并集，互斥动作（如喝水与同时说话）不得并排；故事同时但画面依次呈现仍累加。',
  '- 分组：一组是一次生成，一镜是组内连续画面，一句是一次声音事件。一个场景先用最少的生成组数覆盖，每组不得超过所选模型上限并取合法档位。只在完整台词、动作落稳、视线转移或信息反应后切组；不得截半句、半次递接、走位或尚未落地的因果动作；跨集、常规换场或换日断组。',
  '- 镜内分镜：每镜必须有一个切镜理由（交代关系、辨认细节、情绪反应或动作落点）；不设固定 3 秒或固定小镜头时长，30 秒 4–9 镜、单镜 2.5–5.5 秒仅作观察参考，不能挤压台词或动作；连续说话超过 7 秒检查画面变化，禁止靠重复台词或重演动作补镜。',
  '- 站位与轴线：逐镜承接首末态、视线、左右手、道具、服装、轴版本与侧别；换侧必须有过渡或关系镜；固定物不得镜像；离画不等于离场；没有可靠依据时标待核对。',
  '- 校验：时长、台词/动作覆盖、状态衔接、轴线、赶词或模型档位不合格的组不得进入生成。'
].join('\n');

/** Count only content characters: no whitespace, punctuation or stage markers. */
export function countContentChars(text: string): number {
  return Array.from(text.replace(/[\s\p{P}△▲]/gu, '')).length;
}

const SCRIPT_DIALOGUE_RE = /^△?([^\s△▲【：:][^△▲【：:]{0,39})[：:](.+)$/;

/** Match segment timing: count dialogue words, not the speaker label or tone parenthetical. */
export function countScriptContentChars(text: string): number {
  return text.split(/\r?\n/).reduce((total, line) => {
    const match = SCRIPT_DIALOGUE_RE.exec(line);
    const content = match ? (match[2] ?? '').replace(/（[^）]*）|\([^)]*\)/g, '') : line;
    return total + countContentChars(content);
  }, 0);
}

/** Raw duration before pauses and rounding to the model's supported duration. */
export function estimateSecondsByChars(text: string, charsPerSecond: number = RHYTHM.charsPerSecond): number {
  return countContentChars(text) / charsPerSecond;
}

/** Never produce 3 identical sub-shot sizes in a row. */
export function chooseShotSize(preferred: ShotSize, history: ShotSize[]): ShotSize {
  const last = history.slice(-RHYTHM.maxSameShotSizeRun);
  if (last.length === RHYTHM.maxSameShotSizeRun && last.every((size) => size === preferred)) {
    const index = SHOT_SIZES.indexOf(preferred);
    for (const step of [1, -1, 2, -2]) {
      const candidate = SHOT_SIZES[index + step];
      if (candidate && candidate !== preferred) return candidate;
    }
  }
  return preferred;
}
