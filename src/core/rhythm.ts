/**
 * Shot rhythm rules from the directing standard for Chinese short-drama videos.
 * Every plan-time estimate and every AI-facing prompt template reads these
 * numbers from here so script analysis and the shot list stay in sync.
 */
export const RHYTHM = {
  /** Average content density: 11–13 Chinese characters per second, target 12. */
  charsPerSecond: 12,
  minShotSeconds: 1.5,
  targetShotSeconds: 4,
  /** Planning cap for a single shot (hard cap is 6, average should be 3–4). */
  maxShotSeconds: 5,
  hardMaxShotSeconds: 6,
  targetDialogueChars: 12,
  maxDialogueChars: 18,
  maxActionsPerShot: 1,
  maxDialoguesPerShot: 1,
  maxSameShotSizeRun: 2
} as const;

export const SHOT_SIZES = ['特写', '近景', '中近景', '中景', '中全景'] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];
export type CameraMove = '固定镜头' | '极慢推' | '轻微跟';

/** The rule block appended to every AI-facing prompt template. */
export const RHYTHM_PROMPT_RULES = [
  '【节奏硬性规则｜优先保证信息密度高、不拖沓】',
  '- 内容密度：平均每秒承载 11–13 个汉字（目标 12 字/秒）；目标时长（秒）≈ 总字数 ÷ 12。单句台词尽量控制在 12 字以内，最长不超过 18 字，超长台词拆成多个短镜头。',
  '- 单镜时长：1.5–5 秒（平均 3–4 秒），绝对禁止超过 6 秒。',
  '- 一个镜头只允许：1 个主要动作 + 最多 1 句台词。',
  '- 任意连续 2 秒内必须出现新信息（新动作、新表情、新反应、新道具或新台词）。',
  '- 禁止连续 3 个以上相同景别。',
  '- 全片使用正常实时速度，禁止无必要慢动作、长静止和空镜填充。',
  '- 运镜只允许一种：固定 / 极慢推 / 轻微跟，同一镜头内禁止多重运镜。',
  '任何会导致画面等待或拖沓的处理都必须避免。'
].join('\n');

/** Count only content characters: no whitespace, punctuation or stage markers. */
export function countContentChars(text: string): number {
  return Array.from(text.replace(/[\s\p{P}△▲]/gu, '')).length;
}

/** Duration from content density: chars ÷ 12, clamped to the 1.5–5s planning range. */
export function estimateSecondsByChars(text: string): number {
  const chars = countContentChars(text);
  if (chars === 0) return RHYTHM.minShotSeconds;
  const rounded = Math.ceil((chars / RHYTHM.charsPerSecond) * 2) / 2;
  return Math.min(RHYTHM.maxShotSeconds, Math.max(RHYTHM.minShotSeconds, rounded));
}

/** Never produce 3 identical shot sizes in a row. */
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
