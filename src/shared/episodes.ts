import { JiangxuError } from './errors.ts';

/**
 * Parses an episode selection such as "1-10", "1,3,5-8" or "1、3-5"
 * into a sorted unique list of 1-based episode numbers. Empty input means all.
 */
export function parseEpisodeSelection(
  input: string | number[] | undefined | null
): number[] | undefined {
  if (input == null) return undefined;
  const tokens: string[] = Array.isArray(input)
    ? input.map(String)
    : String(input).split(/[，,、\s]+/);
  const result = new Set<number>();

  for (const raw of tokens) {
    const token = raw.trim();
    if (!token) continue;
    const range = /^(\d{1,3})\s*[-~—–]\s*(\d{1,3})$/.exec(token);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 1 || b < 1 || a > b || b > 2000) {
        throw new JiangxuError('INVALID_INPUT', `集数范围无效：${token}`);
      }
      for (let n = a; n <= b; n++) result.add(n);
      continue;
    }
    if (/^\d{1,3}$/.test(token)) {
      const n = Number(token);
      if (n < 1 || n > 2000) {
        throw new JiangxuError('INVALID_INPUT', `集数无效：${token}`);
      }
      result.add(n);
      continue;
    }
    throw new JiangxuError('INVALID_INPUT', `集数格式无效：${token}（示例：1-10 或 1,3,5-8）`);
  }

  return result.size > 0 ? [...result].sort((a, b) => a - b) : undefined;
}

/** Formats episode numbers into compact range text, e.g. [1,2,3,5] -> "1-3,5". */
export function formatEpisodeSelection(episodes: number[] | undefined | null): string {
  if (!episodes || episodes.length === 0) return '';
  const sorted = [...new Set(episodes)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0]!;
  let prev = start;
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    parts.push(start === prev ? String(start) : `${start}-${prev}`);
    start = prev = cur;
  }
  parts.push(start === prev ? String(start) : `${start}-${prev}`);
  return parts.join(',');
}
