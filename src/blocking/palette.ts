import type { BlockingShotInput } from '../shared/types.ts';
import { JiangxuError } from '../shared/errors.ts';

const BASE_PALETTE = [
  '#E31525',
  '#2363E8',
  '#009B68',
  '#F49808',
  '#843EC7',
  '#00B8D0',
  '#CF408D',
  '#89552B',
  '#819C08',
  '#34445B'
] as const;

function hexToRgb(code: string): [number, number, number] {
  return [
    parseInt(code.slice(1, 3), 16),
    parseInt(code.slice(3, 5), 16),
    parseInt(code.slice(5, 7), 16)
  ];
}

function rgbDistanceSq(a: string, b: string): number {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  return (ar - br) ** 2 + (ag - bg) ** 2 + (ab - bb) ** 2;
}

function hsvToHex(hDeg: number, s: number, v: number): string {
  const h = ((hDeg % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const COLOR_POOL: string[] = [];
for (let h = 22; h < 340; h += 9) {
  for (const s of [0.55, 0.92]) {
    for (const v of [0.55, 0.78, 0.98]) {
      COLOR_POOL.push(hsvToHex(h, s, v));
    }
  }
}

export interface PaletteBook {
  lead: string;
  main: string[];
  cast: Record<string, string>;
  aliases: Record<string, string>;
}

export function lockPalette(
  lead: string,
  mainList: string[],
  shots: BlockingShotInput[],
  aliases: Record<string, string> = {},
  existingCast: Record<string, string> = {}
): PaletteBook {
  const canonical = (n: string) => aliases[n] ?? n;
  if (Object.values(aliases).some((v) => v in aliases) || lead in aliases) {
    throw new JiangxuError('BLOCKING_ERROR', '别名必须直接指向标准角色名，且主角不可作为别名键');
  }

  const peers = new Map<string, Set<string>>();
  const names: string[] = [lead];

  for (const shot of shots) {
    if (shot.focus) shot.focus = canonical(shot.focus);
    const group: string[] = [];
    for (const actor of shot.actors) {
      actor.name = canonical(actor.name);
      if (actor.face) actor.face = canonical(actor.face);
      group.push(actor.name);
    }
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        if (!peers.has(a)) peers.set(a, new Set());
        if (!peers.has(b)) peers.set(b, new Set());
        peers.get(a)!.add(b);
        peers.get(b)!.add(a);
      }
    }
    names.push(...group, ...shot.voiceOnly);
  }

  const main = [...new Set([lead, ...mainList.map(canonical)])];
  const cast: Record<string, string> = {};
  for (const [k, v] of Object.entries(existingCast)) {
    cast[canonical(k)] = v.toUpperCase();
  }

  if (!cast[lead]) {
    cast[lead] = BASE_PALETTE[0];
  } else if (cast[lead] !== BASE_PALETTE[0]) {
    throw new JiangxuError('BLOCKING_ERROR', `主角 ${lead} 色号冲突，必须独占 ${BASE_PALETTE[0]}`);
  }

  const usedColors = new Set(Object.values(cast));
  if (usedColors.size !== Object.keys(cast).length) {
    throw new JiangxuError('BLOCKING_ERROR', '角色锁色存在重复色号');
  }
  for (const c of usedColors) {
    if (!/^#[A-F0-9]{6}$/.test(c)) {
      throw new JiangxuError('BLOCKING_ERROR', `无效的十六进制色号：${c}`);
    }
  }

  const allNames = [...new Set([...main, ...names])];
  for (const n of allNames) {
    if (n in cast) continue;
    if (main.includes(n)) {
      const availableBase = BASE_PALETTE.find((c) => !usedColors.has(c));
      if (availableBase) {
        cast[n] = availableBase;
        usedColors.add(availableBase);
        continue;
      }
    }
    const coStarColors = [...(peers.get(n) ?? [])]
      .map((m) => cast[m])
      .filter((c): c is string => Boolean(c));
    const existingValues = [...usedColors];

    let bestColor = COLOR_POOL[0]!;
    let bestScore = -1;
    for (const candidate of COLOR_POOL) {
      if (usedColors.has(candidate)) continue;
      const minAll = existingValues.reduce((min, v) => Math.min(min, rgbDistanceSq(candidate, v)), Infinity);
      const minPeers = coStarColors.length
        ? coStarColors.reduce((min, v) => Math.min(min, rgbDistanceSq(candidate, v)), Infinity)
        : 0;
      const score = minAll + 3 * minPeers;
      if (score > bestScore) {
        bestScore = score;
        bestColor = candidate;
      }
    }
    cast[n] = bestColor;
    usedColors.add(bestColor);
  }

  return { lead, main, cast, aliases };
}
