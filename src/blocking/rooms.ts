import type { BlockingActorInput, BlockingShotInput, RoomTemplate } from '../shared/types.ts';
import { JiangxuError } from '../shared/errors.ts';

export const PRESET_ROOMS: Readonly<Record<string, RoomTemplate>> = Object.freeze({
  办公室: {
    anchors: [{ name: '办公桌', x: 0, y: 0, w: 1.8, d: 0.8, h: 0.75 }],
    entry: '门口',
    spots: {
      门口: [0, -3, 0],
      办公桌前: [0, -1.1, 0],
      办公桌后: [0, 1.1, 180],
      桌前左侧: [-1.1, -1.1, 90],
      桌前右侧: [1.1, -1.1, 270],
      窗边: [2, 1, 270],
      门口左侧: [-1, -3, 0],
      门口右侧: [1, -3, 0]
    }
  },
  客厅: {
    anchors: [
      { name: '沙发', x: 0, y: 1, w: 2.4, d: 0.8, h: 0.75 },
      { name: '茶几', x: 0, y: -1, w: 1.2, d: 0.6, h: 0.42 }
    ],
    entry: '门口',
    spots: {
      门口: [0, -2.5, 0],
      沙发左侧: [-1.8, 1, 90],
      沙发右侧: [1.8, 1, 270],
      沙发前: [0, 0, 180],
      窗边: [2, -1, 270]
    }
  },
  病房: {
    anchors: [{ name: '病床', x: 0, y: 0, w: 1.1, d: 2.1, h: 0.48 }],
    entry: '门口',
    spots: {
      门口: [0, -2.6, 0],
      病床左侧: [-1.2, 0, 90],
      病床右侧: [1.2, 0, 270],
      床尾: [0, -1.6, 0],
      窗边: [1.8, 1, 270]
    }
  },
  餐厅: {
    anchors: [{ name: '餐桌', x: 0, y: 0, w: 1.8, d: 1, h: 0.75 }],
    entry: '门口',
    spots: {
      门口: [0, -2.5, 0],
      餐桌主位: [0, 1.1, 180],
      餐桌左侧: [-1.5, 0, 90],
      餐桌右侧: [1.5, 0, 270],
      餐桌前: [0, -1.1, 0]
    }
  }
});

type Box2D = [[number, number], [number, number]];
type Point2D = [number, number];

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function isSegmentBlocked(a: Point2D, b: Point2D, boxes: Box2D[]): boolean {
  for (const box of boxes) {
    let lo = 0;
    let hi = 1;
    let outside = false;
    for (let axis = 0; axis < 2; axis++) {
      const p0 = a[axis]!;
      const p1 = b[axis]!;
      const [left, right] = box[axis]!;
      if (p0 === p1) {
        if (p0 < left || p0 > right) {
          outside = true;
          break;
        }
      } else {
        const t1 = (left - p0) / (p1 - p0);
        const t2 = (right - p0) / (p1 - p0);
        lo = Math.max(lo, Math.min(t1, t2));
        hi = Math.min(hi, Math.max(t1, t2));
      }
      if (lo > hi) {
        outside = true;
        break;
      }
    }
    if (!outside) return true;
  }
  return false;
}

export function findFloorPath(start: Point2D, goal: Point2D, boxes: Box2D[]): Point2D[] {
  const points: Point2D[] = [goal];
  for (const [[l, r], [d, u]] of boxes) {
    for (const x of [Number((l - 0.05).toFixed(3)), Number((r + 0.05).toFixed(3))]) {
      for (const y of [Number((d - 0.05).toFixed(3)), Number((u + 0.05).toFixed(3))]) {
        points.push([x, y]);
      }
    }
  }

  interface Node {
    cost: number;
    point: Point2D;
    path: Point2D[];
  }
  const queue: Node[] = [{ cost: 0, point: start, path: [start] }];
  const visited = new Set<string>();
  const key = (p: Point2D) => `${p[0]},${p[1]}`;

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift()!;
    if (current.point[0] === goal[0] && current.point[1] === goal[1]) {
      return current.path;
    }
    const k = key(current.point);
    if (visited.has(k)) continue;
    visited.add(k);

    for (const next of points) {
      if (visited.has(key(next))) continue;
      if (!isSegmentBlocked(current.point, next, boxes)) {
        queue.push({
          cost: current.cost + dist(current.point, next),
          point: next,
          path: [...current.path, next]
        });
      }
    }
  }
  return [];
}

export function placeInRoom(
  shot: BlockingShotInput,
  previous: BlockingShotInput | undefined,
  room: RoomTemplate,
  review: string[]
): { shot: BlockingShotInput; paths: Record<string, Point2D[]> } {
  const spots = room.spots;
  if (!spots || !Object.keys(spots).length) {
    throw new JiangxuError('BLOCKING_ERROR', '场地模板缺少命名落点');
  }
  const anchors = room.anchors ?? [];
  const boxes: Box2D[] = anchors.map((m) => [
    [m.x - m.w / 2 - 0.35, m.x + m.w / 2 + 0.35],
    [m.y - m.d / 2 - 0.35, m.y + m.d / 2 + 0.35]
  ]);

  const prevMap = new Map<string, BlockingActorInput>();
  for (const p of previous?.actors ?? []) {
    prevMap.set(p.name, p);
  }

  const people = shot.actors.map((p) => ({ ...p }));
  const used = new Map<string, Point2D>();
  const paths: Record<string, Point2D[]> = {};

  const reserve = (actor: BlockingActorInput, spot: string, pos: [number, number, number]): boolean => {
    const [x, y, angle] = pos;
    if (isSegmentBlocked([x, y], [x, y], boxes)) return false;
    for (const q of used.values()) {
      if (dist([x, y], q) < 0.84) return false;
    }
    actor.x = x;
    actor.y = y;
    actor.z = 0;
    actor.angle = angle;
    actor.at = spot;
    actor.move = true;
    used.set(actor.name, [x, y]);
    return true;
  };

  // Lock stationary actors first so incoming actors cannot displace them.
  for (const p of people) {
    const prev = prevMap.get(p.name);
    if (
      prev &&
      !p.move &&
      prev.x !== undefined &&
      prev.y !== undefined &&
      prev.angle !== undefined &&
      (p.at === undefined || p.at === prev.at)
    ) {
      reserve(p, prev.at ?? room.entry, [prev.x, prev.y, prev.angle]);
    }
  }

  const obstacles: Box2D[] = [
    ...boxes,
    ...[...used.values()].map<Box2D>(([x, y]) => [
      [x - 0.55, x + 0.55],
      [y - 0.55, y + 0.55]
    ])
  ];

  for (const p of people) {
    if (used.has(p.name)) continue;
    const prev = prevMap.get(p.name);
    const target = p.at ?? room.entry ?? '门口';
    const pos = spots[target];
    if (!pos || !reserve(p, target, pos)) {
      review.push(`${shot.id} ${p.name} 落点 ${target} 未定义、被占用或靠近家具，改用安全位`);
      if (
        prev &&
        prev.x !== undefined &&
        prev.y !== undefined &&
        prev.angle !== undefined &&
        reserve(p, prev.at ?? room.entry, [prev.x, prev.y, prev.angle])
      ) {
        continue;
      }
      const origin: Point2D = pos ? [pos[0], pos[1]] : [0, 0];
      const sortedSpots = Object.keys(spots).sort(
        (a, b) => dist(origin, [spots[a]![0], spots[a]![1]]) - dist(origin, [spots[b]![0], spots[b]![1]])
      );
      const placed = sortedSpots.some((label) => reserve(p, label, spots[label]!));
      if (!placed) {
        throw new JiangxuError('BLOCKING_ERROR', `${shot.id} ${p.name} 无可用落点`);
      }
    }

    if (prev && prev.x !== undefined && prev.y !== undefined) {
      const dest = used.get(p.name)!;
      if (prev.x !== dest[0] || prev.y !== dest[1]) {
        const route = findFloorPath([prev.x, prev.y], dest, obstacles);
        paths[p.name] = route;
        if (!route.length) review.push(`${shot.id} ${p.name} 无可用绕行路径`);
      }
    }
  }

  return {
    shot: { ...shot, actors: people, formation: '固定', anchors },
    paths
  };
}
