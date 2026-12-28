/**
 * Directing rhythm rules for Chinese short-drama videos.
 *
 * Two levels:
 * 1. Generated segments (镜头表 rows): faithful script text, duration follows the
 *    original text at about 12 characters per second (plus a short pause per line).
 *    Whole scenes stay together until they exceed the segment limit, so a segment
 *    is typically 10–26 seconds, not 3–4 seconds.
 * 2. Sub-shots inside one generated video (AI analysis in the prompt): 1.5–5s each,
 *    1 main action + at most 1 dialogue line, no 3 identical shot sizes in a row,
 *    one camera move only.
 */
export const RHYTHM = {
  /** Average content density: 11–13 Chinese characters per second, target 12. */
  charsPerSecond: 12,
  /** Short breath/pause allowance per script line when estimating segment length. */
  linePauseSeconds: 0.25,
  /** Sub-shots inside a generated video: 1.5–5s (hard cap 6s). */
  minSubShotSeconds: 1.5,
  maxSubShotSeconds: 5,
  hardMaxSubShotSeconds: 6,
  targetSubShotSeconds: 4,
  /** Preferred maximum length of one generated segment (~26s reproduces the 26/20/13s example); also limited by the model. */
  maxSegmentSeconds: 26,
  maxSameShotSizeRun: 2
} as const;

export const SHOT_SIZES = ['特写', '近景', '中近景', '中景', '中全景'] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];
export type CameraMove = '固定镜头' | '极慢推' | '轻微跟';

/** The rule block appended to every AI-facing prompt template. */
export const RHYTHM_PROMPT_RULES = [
  '【节奏硬性规则｜优先保证信息密度高、不拖沓；以下“单镜”指本段生成视频内部的小镜头，整段时长由本段原文按约 12 字/秒自动计算】',
  '- 内容密度：平均每秒承载 11–13 个汉字（参考标准 10–15 字/秒）；目标时长（秒）≈ 总字数 ÷ 12。单句台词尽量控制在 12 字以内，最长不超过 18 字；超长台词在镜内拆成多个短镜头，但不得改写、删减或增添台词原文。',
  '- 单镜时长：1.5–5 秒（平均 3–4 秒），绝对禁止超过 6 秒；小镜头时长之和等于本段整段时长。',
  '- 一个小镜头只允许：1 个主要动作 + 最多 1 句台词。',
  '- 任意连续 2 秒内必须出现新信息（新动作、新表情、新反应、新道具或新台词）。',
  '- 禁止连续 3 个以上相同景别。',
  '- 全片使用正常实时速度，禁止无必要慢动作、长静止和空镜填充。',
  '- 运镜只允许一种：固定 / 极慢推 / 轻微跟，同一镜头内禁止多重运镜。',
  '生成时优先保证节奏紧凑、信息密度高；任何会导致画面等待或拖沓的处理都必须避免。'
].join('\n');

/** Count only content characters: no whitespace, punctuation or stage markers. */
export function countContentChars(text: string): number {
  return Array.from(text.replace(/[\s\p{P}△▲]/gu, '')).length;
}

/** Raw content-density duration: characters ÷ 12 (no clamping; used for segment totals). */
export function estimateSecondsByChars(text: string): number {
  return countContentChars(text) / RHYTHM.charsPerSecond;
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
