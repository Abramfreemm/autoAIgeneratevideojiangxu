import assert from 'node:assert/strict';
import test from 'node:test';
import { arrangeFormation } from '../../src/blocking/layout.ts';
import { placeInRoom, PRESET_ROOMS } from '../../src/blocking/rooms.ts';
import type { BlockingActorInput, BlockingShotInput } from '../../src/shared/types.ts';

function shot(cast: (string | BlockingActorInput)[], patch: Partial<BlockingShotInput> = {}): BlockingShotInput {
  return {
    id: 'A',
    ep: 1,
    scene: '1-1',
    place: '空地',
    location: 'L1',
    time: '日',
    title: '开场',
    line: 1,
    formation: '对峙',
    voiceOnly: [],
    actors: cast.map((p) => (typeof p === 'string' ? { name: p } : p)),
    ...patch
  };
}

const centered = { humanCenter: true };

function faces(actor: BlockingActorInput, target: BlockingActorInput): void {
  const dx = target.x! - actor.x!;
  const dy = target.y! - actor.y!;
  const angle = (actor.angle! * Math.PI) / 180;
  const alignment = (Math.sin(angle) * dx + Math.cos(angle) * dy) / Math.hypot(dx, dy);
  assert.ok(alignment > 0.9999, `${actor.name} should face ${target.name}`);
}

test('centering is opt-in and places a solo actor at the origin without changing input', () => {
  const raw = shot(['甲']);
  const legacy = arrangeFormation(raw, '甲');
  assert.equal(legacy.actors[0]!.x, -1.05);
  assert.deepEqual(arrangeFormation(raw, '甲', undefined, { humanCenter: false }), legacy);
  const [solo] = arrangeFormation(raw, '甲', undefined, centered).actors;
  assert.deepEqual([solo!.x, solo!.y, solo!.angle], [0, 0, 180]);
  assert.deepEqual(raw, shot(['甲']));
  assert.deepEqual(arrangeFormation(shot([]), '甲', undefined, centered).actors, []);
});

test('a dialogue pair straddles the origin and faces each other without changing cast order', () => {
  const [right, left] = arrangeFormation(shot(['乙', '甲']), '甲', undefined, centered).actors;
  assert.equal(left!.name, '甲');
  assert.ok(left!.x! < 0 && left!.x === -right!.x!);
  assert.deepEqual([left!.y, right!.y, left!.angle, right!.angle], [0, 0, 90, 270]);
});

test('odd and even groups balance around the on-screen focus or lead with clear floor marks', () => {
  for (let n = 3; n <= 20; n++) {
    const cast = Array.from({ length: n }, (_, i) => `角色${i}`);
    const lead = cast[1]!;
    const focus = n % 2 === 0 ? cast[n - 1] : undefined;
    const { actors } = arrangeFormation(shot(cast, { focus }), lead, undefined, centered);
    const center = actors.find((p) => p.name === (focus ?? lead))!;
    assert.deepEqual([center.x, center.y], [0, 0]);
    assert.equal(actors.filter((p) => p.x! > 0).length, Math.floor((n - 1) / 2));
    for (const axis of ['x', 'y'] as const) {
      assert.ok(Math.abs(actors.reduce((sum, p) => sum + p[axis]!, 0)) <= n * 0.005);
    }
    for (const [i, p] of actors.entries()) {
      if (p !== center) faces(p, center);
      for (const q of actors.slice(i + 1)) {
        assert.ok(Math.hypot(p.x! - q.x!, p.y! - q.y!) > 0.83);
      }
    }
    faces(center, focus ? actors[1]! : actors[0]!);
  }
});

test('preserves explicit angles and gaze, and prefers a reciprocal scene partner', () => {
  const raw = shot([{ name: '甲', angle: 0 }, { name: '乙', face: '丙' }, '丙', { name: '丁', face: '甲' }], {
    focus: '丙'
  });
  const [a, b, c, d] = arrangeFormation(raw, '甲', undefined, centered).actors;
  assert.equal(a!.angle, 0);
  faces(b!, c!);
  faces(c!, b!);
  faces(d!, a!);
  const missing = shot(['甲', '乙', '丙'], { focus: '已离场' });
  assert.equal(arrangeFormation(missing, '乙', undefined, centered).actors[1]!.x, 0);
});

test('fixed, room, anchored, explicit side, manual and special layouts stay on the original path', () => {
  const room = placeInRoom(shot(['甲', '乙']), undefined, PRESET_ROOMS['办公室']!, []).shot;
  const cases = [
    room,
    shot(['甲', '乙', '丙'], { anchors: [{ name: '柜台', x: 0, y: 0, w: 2, d: 1, h: 1 }] }),
    shot([{ name: '甲', side: 1 }, '乙', { name: '丙', side: -1 }]),
    shot([{ name: '甲', x: 4, y: -2, angle: 17 }, '乙', '丙']),
    shot([{ name: '甲', at: '门口' }, '乙', '丙'])
  ];
  for (const formation of ['固定', '围桌', '围观', '会谈', '车内', '床边', undefined] as const) {
    cases.push(shot(['甲', '乙', '丙'], { formation }));
  }
  for (const raw of cases) {
    assert.deepEqual(arrangeFormation(raw, '甲', undefined, centered), arrangeFormation(raw, '甲'));
  }
});

test('continuity keeps existing marks and headings; only the entrant yields and turns to the partner', () => {
  const prior = arrangeFormation(shot([{ name: '甲', angle: 23 }]), '甲', undefined, centered);
  const next = shot(['乙', '甲', '丙'], { id: 'B', continueFrom: 'A', focus: '乙' });
  const [b, a, c] = arrangeFormation(next, '甲', prior, centered).actors;
  assert.deepEqual(a, prior.actors[0]);
  assert.ok(Math.hypot(b!.x!, b!.y!) > 0.83);
  faces(b!, a!);
  faces(c!, b!);
  const anchored = { ...prior, anchors: PRESET_ROOMS['办公室']!.anchors };
  assert.deepEqual(arrangeFormation(next, '甲', anchored, centered), arrangeFormation(next, '甲', anchored));
  assert.throws(() => arrangeFormation(next, '甲', { ...prior, location: 'L2' }, centered), /场地不符/);
});
