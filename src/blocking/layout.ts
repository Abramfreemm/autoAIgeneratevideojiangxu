import type { BlockingActorInput, BlockingShotInput, RoomAnchor } from '../shared/types.ts';
import { JiangxuError } from '../shared/errors.ts';

function actorHeight(actor: BlockingActorInput): number {
  if (actor.height !== undefined) return Number(actor.height);
  const age = actor.age ?? 20;
  return age < 16 ? Math.min(1.75, 0.78 + 0.06 * age) : 1.75;
}

function placeAroundFocus(focus: BlockingActorInput, others: BlockingActorInput[]): void {
  const count = others.length;
  focus.x = count === 1 ? -1 : 0;
  focus.y = 0;
  if (count === 0) {
    focus.angle ??= 180; // Face downstage when there is no scene partner.
    return;
  }
  if (count === 1) {
    others[0]!.x = 1;
    others[0]!.y = 0;
    return;
  }

  // Fill an ellipse in mirrored pairs, downstage first. An odd last partner
  // gets the upstage point. Grow both radii with the cast to keep clear gaps.
  const radiusX = Math.max(1.7, count * 0.3);
  const radiusY = Math.max(1.6, count * 0.25);
  for (const [i, p] of others.entries()) {
    const slot = 2 * Math.floor(i / 2) + 1;
    const t = (slot / count - 0.5) * Math.PI;
    const side = i % 2 === 0 ? 1 : -1;
    p.x = Number((side * radiusX * Math.cos(t)).toFixed(2));
    p.y = Number((radiusY * Math.sin(t)).toFixed(2));
  }
}

export function arrangeFormation(
  rawShot: BlockingShotInput,
  lead: string,
  previous?: BlockingShotInput,
  options?: { humanCenter: boolean }
): BlockingShotInput {
  let shot: BlockingShotInput = {
    ...rawShot,
    actors: rawShot.actors.map((a) => ({ ...a })),
    anchors: rawShot.anchors ? [...rawShot.anchors] : []
  };

  if (shot.formation === '车内') {
    const seats = shot.actors.map((p, idx) => ({
      ...p,
      x: p.x ?? (idx % 2 === 0 ? -0.5 : 0.5),
      y: p.y ?? Number((1.3 * Math.floor(idx / 2)).toFixed(2)),
      angle: p.angle ?? 180,
      pose: p.vehiclePose ?? '坐'
    }));
    shot = { ...shot, actors: seats, formation: '固定' };
  }

  const actors = shot.actors;
  const style = shot.formation ?? '固定';
  let anchors: RoomAnchor[] = [...(shot.anchors ?? [])];

  const byName = new Map<string, BlockingActorInput>();
  for (const p of actors) {
    if (byName.has(p.name)) {
      throw new JiangxuError('BLOCKING_ERROR', `同一镜头存在重复人物：${p.name}`);
    }
    byName.set(p.name, p);
  }

  let autoFocus: BlockingActorInput | undefined;
  let autoPartner: BlockingActorInput | undefined;
  if (
    options?.humanCenter === true &&
    style === '对峙' &&
    actors.length > 0 &&
    !anchors.length &&
    !(shot.continueFrom && previous?.anchors?.length) &&
    actors.every((p) =>
      p.x === undefined && p.y === undefined && p.z === undefined &&
      p.at === undefined && p.side === undefined && p.support === undefined
    )
  ) {
    // Only propose new floor marks. Continuity and collision checks below still take precedence.
    const focus = byName.get(shot.focus ?? lead) ?? byName.get(lead) ?? actors[0]!;
    const others = actors.filter((p) => p !== focus);
    autoFocus = focus;
    autoPartner = others.find((p) => p.face === focus.name)
      ?? others.find((p) => p.name === lead)
      ?? others[0];
    placeAroundFocus(focus, others);
  } else if (style !== '固定' && actors.length > 0) {
    const focusName = shot.focus ?? (byName.has(lead) ? lead : actors[0]!.name);
    const focusActor = byName.get(focusName) ?? actors[0]!;
    const order = [focusActor, ...actors.filter((p) => p.name !== focusActor.name)];
    const count = order.length;
    const radius = Math.max(1.5, count * 0.23);

    if (anchors.length === 0) {
      if (style === '围桌') {
        const size = Number((2 * radius - 1.25).toFixed(2));
        anchors = [{ name: '圆桌', x: 0, y: 0, w: size, d: size, h: 0.72 }];
      } else if (style === '床边') {
        anchors = [{ name: '床', x: 0, y: 0, w: 1.05, d: 2.12, h: 0.49 }];
      } else if (style === '会谈') {
        anchors = [{ name: '茶几', x: 0, y: 0, w: 0.85, d: 1.3, h: 0.45 }];
      }
    }

    for (let j = 0; j < order.length; j++) {
      const p = order[j]!;
      if (p.x !== undefined && p.y !== undefined) continue;
      let x = 0;
      let y = 0;
      if (style === '围桌') {
        const t = (Math.PI * 2 * j) / count;
        x = radius * Math.sin(t);
        y = radius * Math.cos(t);
      } else if (style === '床边' && j === 0) {
        x = 0;
        y = 0;
        p.pose = '躺';
        p.z = 0.49;
        p.angle = 0;
      } else if (style === '床边' || (style === '围观' && j >= 2)) {
        const k = j - (style === '床边' ? 1 : 2);
        const n = count - j + k;
        const t = (k - (n - 1) / 2) * Math.min(0.56, 4.3 / Math.max(n - 1, 1));
        const r = Math.max(2.22, n * 0.3);
        x = r * Math.sin(t);
        y = r * Math.cos(t);
      } else {
        const side = p.side ?? (j % 2 === 0 ? -1 : 1);
        let k = 0;
        for (let l = 0; l < j; l++) {
          const prevSide = order[l]!.side ?? (l % 2 === 0 ? -1 : 1);
          if (prevSide === side) k++;
        }
        x = side * (1.05 + 0.79 * k);
        y = (k % 2 === 1 ? 1 : -1) * Math.floor((k + 1) / 2) * 1.26;
      }
      p.x = Number(x.toFixed(2));
      p.y = Number(y.toFixed(2));
    }
  }

  const locked = new Set<string>();
  if (shot.continueFrom) {
    if (!previous || previous.id !== shot.continueFrom || previous.location !== shot.location) {
      throw new JiangxuError('BLOCKING_ERROR', `${shot.id} 接戏编号或场地不符`);
    }
    if (!rawShot.anchors?.length && previous.anchors?.length) {
      anchors = [...previous.anchors];
    }
    for (const old of previous.actors) {
      const p = byName.get(old.name);
      if (p) locked.add(old.name);
      if (p && !p.move) {
        p.x = old.x ?? 0;
        p.y = old.y ?? 0;
        p.z = old.z ?? 0;
        p.angle = old.angle ?? 0;
      }
    }
  }

  // Keep manually fixed or inherited positions intact, shift newcomers away from collisions.
  const fixed: BlockingActorInput[] = [];
  for (let i = 0; i < actors.length; i++) {
    const raw = rawShot.actors[i];
    const p = actors[i]!;
    if (
      (raw && raw.x !== undefined) ||
      (shot.continueFrom && locked.has(p.name) && !p.move)
    ) {
      fixed.push(p);
    }
  }

  for (const p of actors) {
    if (fixed.includes(p)) continue;
    const baseX = p.x ?? 0;
    const baseY = p.y ?? 0;
    for (let step = 0; step < 32; step++) {
      const clear = fixed.every(
        (q) => Math.hypot((p.x ?? 0) - (q.x ?? 0), (p.y ?? 0) - (q.y ?? 0)) > 0.83
      );
      if (clear) break;
      p.x = Number((baseX + (baseX >= 0 ? 1 : -1) * 0.87 * (step + 1)).toFixed(2));
      p.y = baseY;
    }
    fixed.push(p);
  }

  for (const p of actors) {
    p.z = p.z ?? 0;
    const goal = p.face ? byName.get(p.face) : p === autoFocus ? autoPartner : autoFocus;
    const targetX = goal?.x ?? 0;
    const targetY = goal?.y ?? 0;
    if (p.angle === undefined || p.face) {
      const deg = Math.round((Math.atan2(targetX - (p.x ?? 0), targetY - (p.y ?? 0)) * 180) / Math.PI);
      p.angle = ((deg % 360) + 360) % 360;
    }
    const h = actorHeight(p);
    if (h < 0.45 || h > 2.6) {
      throw new JiangxuError('BLOCKING_ERROR', `${p.name} 身高 ${h} 超出建模范围`);
    }
  }

  return { ...shot, actors, anchors };
}
