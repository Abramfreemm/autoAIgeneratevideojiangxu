import type { BlockingActorInput, BlockingShotInput } from '../shared/types.ts';
import { AUDIO_TAG_RE } from './parser.ts';

export interface VoiceDecision {
  id: string;
  name: string;
  source: string;
  visible: boolean;
  evidence: string;
}

export function separateVisibility(
  shot: BlockingShotInput,
  aliases: Record<string, string>
): VoiceDecision[] {
  const canonical = (n: string) => aliases[n] ?? n;
  const voices = new Set((shot.voiceOnly ?? []).map(canonical));
  const roster = new Map<string, BlockingActorInput>();
  const audio = new Set<string>(voices);
  const notes: VoiceDecision[] = [];

  for (const p of shot.actors) {
    const name = canonical(p.name);
    const tag = p.voice ?? '';
    if (tag) audio.add(name);
    const visible =
      p.visible !== undefined
        ? p.visible
        : Boolean(p.visualEvidence) || !(voices.has(name) || AUDIO_TAG_RE.test(tag));

    if (!visible) {
      audio.add(name);
    } else if (!roster.has(name)) {
      roster.set(name, { ...p, name });
    }
    if (tag || voices.has(name) || !visible) {
      notes.push({
        id: shot.id,
        name,
        source: tag || '仅声',
        visible,
        evidence: p.visualEvidence ?? p.reason ?? ''
      });
    }
  }

  for (const p of roster.values()) {
    if (p.face && !roster.has(canonical(p.face)) && audio.has(canonical(p.face))) {
      delete p.face;
    }
  }
  if (shot.focus && !roster.has(canonical(shot.focus)) && audio.has(canonical(shot.focus))) {
    delete shot.focus;
  }

  shot.actors = [...roster.values()];
  shot.voiceOnly = [...audio].filter((n) => !roster.has(n)).sort();
  shot.voOnScreen = [...audio].filter((n) => roster.has(n)).sort();

  for (const n of shot.voiceOnly) {
    if (!notes.some((t) => t.id === shot.id && t.name === n)) {
      notes.push({ id: shot.id, name: n, source: '仅声', visible: false, evidence: '计划明确标记' });
    }
  }

  const onScreenSet = new Set(shot.voOnScreen);
  for (const t of notes) {
    t.visible = onScreenSet.has(t.name);
  }
  return notes;
}

function carryActors(shot: BlockingShotInput): BlockingActorInput[] {
  return shot.actors.map((p) => {
    const copy = { ...p };
    delete copy.move;
    delete copy.voice;
    delete copy.visible;
    delete copy.visualEvidence;
    delete copy.reason;
    return copy;
  });
}

export function expandTimeline(
  baseShots: BlockingShotInput[],
  aliases: Record<string, string>,
  roomLocations: Set<string>
): { shots: BlockingShotInput[]; decisions: VoiceDecision[]; warnings: string[] } {
  const canonical = (n: string) => aliases[n] ?? n;
  const history = new Map<string, BlockingShotInput>();
  const shots: BlockingShotInput[] = [];
  const decisions: VoiceDecision[] = [];
  const warnings: string[] = [];

  const emit = (s: BlockingShotInput) => {
    decisions.push(...separateVisibility(s, aliases));
    history.set(s.id, s);
    shots.push(s);
  };

  for (const rawBase of baseShots) {
    const base: BlockingShotInput = { ...rawBase, actors: rawBase.actors.map((a) => ({ ...a })) };
    const events = base.events ?? [];
    delete base.events;

    if (base.inheritCast) {
      const prior = base.continueFrom ? history.get(base.continueFrom) : undefined;
      if (prior && prior.location === base.location && base.actors.length === 0) {
        base.actors = carryActors(prior);
        if (prior.formation && !base.formation) base.formation = prior.formation;
        if (prior.focus && !base.focus) base.focus = prior.focus;
        if (prior.actors.length === 0) delete base.continueFrom;
      } else {
        warnings.push(`${base.id} 名单继承失败，检查场地、前段及开场名单`);
        delete base.continueFrom;
      }
    }

    emit(base);
    let current = base;
    let eventIndex = 0;

    for (const ev of events) {
      eventIndex++;
      const ident = ev.id ?? `${base.id}-${String(eventIndex).padStart(2, '0')}`;
      const previous = history.get(ev.resume ?? current.id);
      if (!previous || previous.location !== base.location) {
        warnings.push(`${base.id} 续接目标缺失或跨地点 ${ident}`);
        continue;
      }

      const roster = new Map<string, BlockingActorInput>();
      for (const a of carryActors(previous)) {
        roster.set(a.name, a);
      }

      for (const rawName of ev.exit ?? []) {
        const n = canonical(rawName);
        if (!roster.delete(n)) {
          warnings.push(`${base.id} 离场者不在场 ${rawName}`);
        }
      }

      for (const entry of ev.enter ?? []) {
        const actor: BlockingActorInput =
          typeof entry === 'string' ? { name: entry, pose: '站' } : { pose: '站', ...entry };
        const n = canonical(actor.name);
        if (roster.has(n)) {
          warnings.push(`${base.id} 重复进场 ${n}`);
        } else {
          roster.set(n, { ...actor, name: n });
        }
      }

      for (const [rawName, target] of Object.entries(ev.to ?? {})) {
        const n = canonical(rawName);
        const existing = roster.get(n);
        if (!existing || !target) {
          warnings.push(`${base.id} 移动主体或落点无效 ${rawName}`);
        } else if (!roomLocations.has(base.location)) {
          warnings.push(`${base.id} 未登记场地 ${ident}`);
        } else {
          existing.at = target;
          existing.move = true;
          existing.pose = '站';
          delete existing.face;
          delete existing.support;
          delete existing.z;
        }
      }

      for (const [rawName, pose] of Object.entries(ev.poses ?? {})) {
        const n = canonical(rawName);
        const existing = roster.get(n);
        if (!existing) {
          warnings.push(`${base.id} 姿态主体不在场 ${n}`);
        } else {
          existing.pose = pose;
        }
      }

      for (const p of roster.values()) {
        if (p.face && !roster.has(canonical(p.face))) {
          delete p.face;
        }
      }

      const nextShot: BlockingShotInput = {
        id: ident,
        ep: base.ep,
        scene: base.scene,
        place: base.place,
        location: base.location,
        time: base.time,
        title: ev.title ?? ident,
        line: ev.line ?? base.line,
        formation: ev.resume ? previous.formation : (base.formation ?? '对峙'),
        anchors: ev.resume ? previous.anchors : base.anchors,
        focus: previous.focus && roster.has(previous.focus) ? previous.focus : undefined,
        continueFrom: previous.actors.length > 0 && roster.size > 0 ? previous.id : undefined,
        actors: [...roster.values()],
        voiceOnly: (ev.voice ?? []).filter((v) => !roster.has(canonical(v))),
        inferred: Boolean(ev.inferred)
      };

      for (const v of ev.voice ?? []) {
        const n = canonical(v);
        const present = roster.get(n);
        if (present) {
          present.voice = 'VO';
          present.visible = true;
          present.visualEvidence = '延续在场';
        }
      }

      emit(nextShot);
      current = nextShot;
    }
  }

  return { shots, decisions, warnings };
}
