// A flashback is not a cast entrance. Only explicit numbered visual cues establish a separate cut.
import type { ParsedScene } from './parser.ts';
import type { BlockingStageState, ActorPosition } from '../shared/types.ts';
import { arrangeFormation } from './layout.ts';

export function openingState(stage: BlockingStageState, line: number, lead: string): BlockingStageState {
  const insert = stage.inserts?.[line];
  if (!insert) return stage;
  const id = `${stage.id}-insert-${insert.index}`;
  const arranged = arrangeFormation(
    {
      id,
      scene: stage.scene,
      ep: stage.ep,
      line,
      formation: '对峙',
      time: '',
      location: id,
      title: `闪回${insert.index}`,
      place: `闪回${insert.index}`,
      actors: insert.names.map((name) => ({ name })),
      voiceOnly: []
    },
    lead,
    undefined,
    { humanCenter: true }
  );
  const positions: Record<string, ActorPosition> = {};
  for (const a of arranged.actors)
    positions[a.name] = { x: a.x ?? 0, y: a.y ?? 0, z: a.z ?? 0, pose: a.pose ?? '站', angle: a.angle ?? 0 };
  return {
    ...stage,
    positions,
    present: insert.names,
    voiceOnly: stage.voiceOnly.filter((name) => !insert.names.includes(name))
  };
}

export function flashLines(body: Array<[number, string]>) {
  const lines = new Map<number, number>();
  let current = 0;
  for (const [line, text] of body) {
    const visual = text.normalize('NFKC').replace(/^[△▲\s]+/, '');
    if (
      /^(?:[【[(]?\s*(?:闪回|闪切|回忆)(?:完|结束|止)|[【[(]?\s*(?:回到现实|切回现实|回到当下|切回当下|回到现在))/.test(
        visual
      )
    )
      current = 0;
    const n = /^(?:[【[(]\s*)?(?:闪切|闪回)\s*([1-9]\d{0,2})\s*(?=[】\]) ·、：:]|$)/.exec(visual);
    if (n) current = Number(n[1]);
    if (current) lines.set(line, current);
  }
  return lines;
}
function onScreen(text: string, name: string) {
  if (!name || !text.includes(name)) return false;
  if (/^[△▲]/.test(text)) return !text.includes(`${name}的声音`) && !text.includes(`${name}的画外音`);
  const head = text.split(/[：:]/, 1)[0] ?? '';
  return /[：:]/.test(text) && head.trim().startsWith(name) && !/(?:\bV\.?O\b|\bO\.?S\b|旁白|画外|心声)/i.test(head);
}
export function separateFlashCast(scene: ParsedScene, aliases: Record<string, string>) {
  const lines = flashLines(scene.rawBody);
  if (!lines.size) return { lines, casts: new Map<number, string[]>(), only: new Set<string>() };
  const candidates = [...new Set([...Object.keys(scene.listed), ...scene.speech, ...Object.keys(scene.sounds)])];
  const casts = new Map<number, string[]>();
  const normal = new Set<string>();
  for (const [line, raw] of scene.rawBody.slice(1)) {
    const text = raw.trim();
    if (/^(?:出场|主要)?人物[:：]/.test(text)) continue;
    const idx = lines.get(line);
    const names: string[] = [];
    for (const n of candidates) {
      if (onScreen(text, n) || Object.keys(aliases).some((a) => aliases[a] === n && onScreen(text, a))) names.push(n);
    }
    if (idx) casts.set(idx, [...new Set([...(casts.get(idx) ?? []), ...names])]);
    else names.forEach((n) => normal.add(n));
  }
  return { lines, casts, only: new Set([...casts.values()].flat().filter((n) => !normal.has(n))) };
}
export function segmentOccupants(units: Array<{ line: number; stage: BlockingStageState }>) {
  const present = new Set<string>(),
    flashes = new Map<number, string[]>();
  let normal = false;
  for (const { line, stage } of units) {
    const insert = stage.inserts?.[line];
    if (insert) {
      flashes.set(insert.index, insert.names);
      continue;
    }
    normal = true;
    if (stage.transitionLine === line && stage.before) Object.keys(stage.before).forEach((n) => present.add(n));
    Object.keys(stage.positions).forEach((n) => present.add(n));
  }
  return { present, flashes, normal };
}
