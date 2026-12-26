import type { BlockingActorInput, BlockingEventInput, BlockingShotInput, RoomTemplate } from '../shared/types.ts';
import { JiangxuError } from '../shared/errors.ts';
import { splitBilingualPairs } from '../core/bilingual.ts';

export const SCENE_HEAD_RE = /^(\d{1,3})\s*[-—－–]\s*(\d{1,2})(?!\d)(.*)/;
export const CAST_LINE_RE = /(?:出场|主要)?人物[:：](.*)/;
export const AUDIO_TAG_RE = /V\.?O|O\.?S|心声|画外|录音|电话|听筒|旁白|广播|语音|提示音|门外声|消息/i;
export const GENERIC_ACTOR_RE = /若干|众人|宾客|路人|群众|群演|旁白|系统|男声|女声|提示音|同上/;
export const EPISODE_LINE_RE = /^(第\s*[零一二三四五六七八九十百\d]+\s*集|EP\s*\d+)/i;

const ROOM_TEMPLATES = ['办公室', '客厅', '病房', '餐厅'] as const;

const ENTER_PATTERN =
  '推门(?:快步)?(?:而入|走入|进入)|走进办公室|推开办公室的门|冲进办公室|走了进来|走进来|推门进来|走进';
const EXIT_PATTERN =
  '走出办公室|退出办公室|离开办公室|退出房间|转身离去|走了出去|转身离开|离开$';

const POSE_MAP: Record<string, string> = {
  站起身: '站',
  站起来: '站',
  起身: '站',
  坐下: '坐',
  跪下: '跪',
  蹲下: '蹲',
  坐在: '坐',
  跪在: '跪',
  趴在: '躺',
  躺在: '躺'
};

const ACTION_RE = new RegExp(
  `^(?:转身|大步|快步|径直|缓缓|猛地|气冲冲地|突然|一把|从办公椅上)*(${ENTER_PATTERN}|${EXIT_PATTERN}|${Object.keys(POSE_MAP).join('|')}|(?:走到|来到|回到|走向|退到|移至)[^。]+)`
);
const ENTER_EXACT_RE = new RegExp(`^(?:${ENTER_PATTERN})$`);
const EXIT_EXACT_RE = new RegExp(`^(?:${EXIT_PATTERN})$`);
const PROOF_RE =
  /^(?:站|坐|跪|蹲|走|跑|抬|抱|握|手|身|穿|趴|躺|挥|低头|盯|望|看|拿|推|冲|转身|一把|伸|抓|怒视|从|端坐|端着|震惊|愣|愤怒|发抖|微笑|泪|抹|攥|搂|捂|猛地|凝视|摸|掏|闭|睁|脸|眉)/;

export interface ParsedScene {
  scene: string;
  ep: number;
  line: number;
  heading: string;
  place: string;
  time: string;
  rawBody: Array<[number, string]>;
  dialogue: Array<[number, string]>;
  listed: Record<string, string>;
  speech: Set<string>;
  sounds: Record<string, string>;
  moves: Array<[number, string]>;
  infer: boolean;
}

export function cleanActorToken(raw: string): string {
  return raw.replace(/（[^）]*）|\([^)]*\)|【.*?】/g, '').replace(/^[\s，。：:]+|[\s，。：:]+$/g, '');
}

export function normalizeLocationName(place: string, edits: Record<string, string> = {}): string {
  if (place in edits) return edits[place]!;
  return place.replace(/\s+/g, '').replace(/(办公室|客厅|病房|餐厅)内$/, '$1');
}

export function inferRoomTemplateName(name: string): string | undefined {
  return ROOM_TEMPLATES.find((room) => name.endsWith(room));
}

export function parseScenes(rawLines: string[], warnings: string[]): ParsedScene[] {
  let effectiveLines = rawLines;
  const heads: Array<{ idx: number; ep: number; num: number; text: string }> = [];
  const ignoredLines = new Set<number>();

  for (let i = 0; i < effectiveLines.length; i++) {
    const trimmed = (effectiveLines[i] ?? '').trim();
    if (heads.length > 0 && /^附录[:：]/.test(trimmed)) {
      effectiveLines = effectiveLines.slice(0, i);
      break;
    }
    const m = SCENE_HEAD_RE.exec(trimmed);
    if (!m) continue;
    const ep = Number(m[1]);
    const num = Number(m[2]);
    const text = (m[3] ?? '').replace(/^[\s：:]+|[\s：:]+$/g, '');
    if (!ep || !num || /^(?:岁|[sS]｜)/.test(text) || /｜\d+-\d+/.test(text)) continue;
    const previous = heads[heads.length - 1];
    // Bilingual scripts often place the English translation header directly
    // below the Chinese one with the same scene number (e.g. "1-1：夜 内 黑水池"
    // followed by "1-1 NIGHT - INT. BLACKWATER POOL"). Treat it as part of the
    // same scene header instead of a duplicate scene.
    if (previous && previous.ep === ep && previous.num === num && i === previous.idx + 1) {
      ignoredLines.add(i);
      continue;
    }
    heads.push({ idx: i, ep, num, text });
  }

  const starts = heads
    .map((h, j) => (h.ep === 1 && h.num === 1 ? j : -1))
    .filter((j) => j >= 0);

  let selectedHeads = heads;
  if (starts.length > 1) {
    const lastStart = starts[starts.length - 1]!;
    warnings.push(`多处 1-1，采用最后一版，起始行 ${heads[lastStart]!.idx + 1}`);
    selectedHeads = heads.slice(lastStart);
  } else if (starts.length === 1) {
    selectedHeads = heads.slice(starts[0]!);
  }

  if (!selectedHeads.length) {
    throw new JiangxuError('SCRIPT_PARSE_ERROR', '找不到数字分场标题（例如 1-1 车站 内 夜）');
  }

  const seenSceneIds = new Set<string>();
  const scenes: ParsedScene[] = [];
  let lastEp = 0;
  let lastNum = 0;

  for (let j = 0; j < selectedHeads.length; j++) {
    const h = selectedHeads[j]!;
    const sn = `${h.ep}-${h.num}`;
    if (seenSceneIds.has(sn)) {
      throw new JiangxuError('SCRIPT_PARSE_ERROR', `分场号重复（${sn}），请先区分不同场次`);
    }
    seenSceneIds.add(sn);

    const expectedNext = (h.ep === lastEp && h.num === lastNum + 1) || (h.ep === lastEp + 1 && h.num === 1);
    if (j > 0 && !expectedNext) {
      warnings.push(`${sn} 行${h.idx + 1} 跳号或重复，请比对原稿`);
    }
    lastEp = h.ep;
    lastNum = h.num;

    const endIdx = j + 1 < selectedHeads.length ? selectedHeads[j + 1]!.idx : effectiveLines.length;
    let text = h.text.split(CAST_LINE_RE)[0]?.trim() ?? '';
    const period='深夜|黄昏|清晨|早晨|傍晚|凌晨|午后|下午|上午|正午|白天|日间|夜间|雪日|日|夜|晚|晨|昏';
    if (/[^ ]+[/／][内外]/.test(text) && text.includes(' ')) {
      text = text.replace(/ [^ ]+[/／][内外](?:—外)?(?:（.*）)?$/, (match) =>
        new RegExp(`^ (?:${period})`).test(match) ? match : ''
      );
    }
    const marker=`(?:(${period})[\\s/／·]*[内外]|[内外][\\s/／·]*(${period}))`;
    const leading=new RegExp(`^${marker}\\s*`),trailing=new RegExp(`[\\s·]*${marker}$`);
    const mark=leading.exec(text)??trailing.exec(text);
    const timeMatch=mark ? [mark[1]??mark[2]??''] : new RegExp(`(?:${period})`).exec(text);
    let place = text
      .replace(leading,'').replace(trailing,'')
      .replace(/^[\s：:]+|[\s：:]+$/g, '');

    const rawBody: Array<[number, string]> = [];
    for (let k = h.idx; k < endIdx; k++) {
      if (ignoredLines.has(k)) continue;
      rawBody.push([k + 1, (effectiveLines[k] ?? '').trim()]);
    }

    scenes.push({
      scene: sn,
      ep: h.ep,
      line: h.idx + 1,
      heading: (effectiveLines[h.idx] ?? '').trim(),
      place: place || '未标场地',
      time: timeMatch?.[0] ?? '',
      rawBody,
      dialogue: [],
      listed: {},
      speech: new Set<string>(),
      sounds: {},
      moves: [],
      infer: false
    });
  }

  return scenes;
}

export function inspectScene(
  scene: ParsedScene,
  previousListed: Record<string, string>,
  aliases: Record<string, string>,
  warnings: string[]
): Record<string, string> {
  const dialogue: Array<[number, string]> = [];
  const listed: Record<string, string> = {};
  const speech = new Set<string>();
  const sounds: Record<string, string> = {};
  const moves: Array<[number, string]> = [];
  let foundCast = false;

  const { primary: analysisLines } = splitBilingualPairs(scene.rawBody);

  for (const [line, t] of analysisLines) {
    const castMatch = line === scene.line ? CAST_LINE_RE.exec(t) : new RegExp('^' + CAST_LINE_RE.source).exec(t);
    if (castMatch) {
      foundCast = true;
      const body = castMatch[1] ?? '';
      const stripped = body.replace(/（[^）]*）/g, '');
      for (const raw of stripped.split(/[、，,；]/)) {
        const n = cleanActorToken(raw);
        if (n === '同上') {
          Object.assign(listed, previousListed);
        } else if (n && !['无', '空镜', '无人物'].includes(n) && n.length <= 12) {
          listed[aliases[n] ?? n] = n;
        }
      }
      const tagRe = /([^、，,；（）]+)（([^）]+)）/g;
      let tm: RegExpExecArray | null;
      while ((tm = tagRe.exec(body)) !== null) {
        if (AUDIO_TAG_RE.test(tm[2] ?? '')) {
          const rawName = (tm[1] ?? '').trim();
          sounds[aliases[rawName] ?? rawName] = tm[2]!;
        }
      }
    } else if (t.startsWith('△') || t.startsWith('▲')) {
      moves.push([line, t.slice(1).trim()]);
    } else if (t.includes('：') || t.includes(':')) {
      dialogue.push([line, t]);
      const head = t.split(/[:：]/, 1)[0] ?? '';
      const nameClean = cleanActorToken(
        cleanActorToken(head).replace(/(?:VO|OS|心声|画外音).*/i, '')
      );
      if (
        !/^[\u4e00-\u9fa5A-Za-z·甲乙丙丁0-9]{1,8}$/.test(nameClean) ||
        ['字幕', '音效', '特写', '镜头', '注', '人物', '时间', '地点'].includes(nameClean)
      ) {
        continue;
      }
      const canonical = aliases[nameClean] ?? nameClean;
      const audioTag = AUDIO_TAG_RE.exec(head);
      if (audioTag) {
        sounds[canonical] = audioTag[0];
      } else {
        speech.add(canonical);
      }
    }
  }

  if (!foundCast) {
    warnings.push(`${scene.scene} 无人物表，按说话人与动作推定`);
    for (const n of [...speech].sort()) {
      listed[n] = n;
    }
  }

  scene.dialogue = dialogue;
  scene.listed = listed;
  scene.speech = speech;
  scene.sounds = sounds;
  scene.moves = moves;
  scene.infer = !foundCast;
  return listed;
}

export function rankCast(scenes: ParsedScene[]): string[] {
  const scores = new Map<string, number>();
  const bump = (name: string, weight: number) => {
    scores.set(name, (scores.get(name) ?? 0) + weight);
  };
  for (const s of scenes) {
    const presentSet = new Set<string>([
      ...Object.keys(s.listed),
      ...s.speech,
      ...Object.keys(s.sounds)
    ]);
    for (const n of presentSet) bump(n, 1);
    for (const n of s.speech) bump(n, 1);
  }
  return [...scores.entries()]
    .filter(([n]) => !GENERIC_ACTOR_RE.test(n))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
    .map(([n]) => n);
}

export function planSceneShot(
  s: ParsedScene,
  locationId: string,
  room: RoomTemplate | undefined,
  knownCast: string[],
  aliases: Record<string, string>,
  warnings: string[]
): BlockingShotInput {
  const names = [...Object.keys(s.listed)];
  if (s.infer) {
    for (const n of knownCast.slice(0, 20)) {
      if (!names.includes(n) && s.moves.some(([, t]) => t.startsWith(n))) {
        names.push(n);
      }
    }
  }

  const pool = new Set<string>([...names, ...Object.keys(s.sounds)]);
  const aliasKeys = Object.entries(aliases)
    .filter(([, target]) => pool.has(target))
    .map(([alias]) => alias);
  const labels = [...new Set([...pool, ...aliasKeys])].sort((a, b) => b.length - a.length || a.localeCompare(b));

  const proof = new Map<string, string>();
  const firstEvent = new Map<string, BlockingEventInput>();
  const events: BlockingEventInput[] = [];
  const offScreen = new Set<string>();

  for (const [line, t] of s.moves) {
    let subject: string | null = null;
    for (const n of [...pool].sort()) {
      if (!t.includes(n)) continue;
      const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`${escaped}[^，。]{0,12}(?:呼喊声|求救声|的声音)`).test(t) && /耳畔|传来|响起|手机|电话/.test(t)) {
        if (!(n in s.sounds)) s.sounds[n] = '画外声';
        offScreen.add(n);
      }
      if (new RegExp(`(?:新生|抱过|抱着|襁褓里的|包被里的|摇篮里的)${escaped}`).test(t)) {
        if (!proof.has(n)) proof.set(n, t.slice(0, 70));
      }
      if (new RegExp(`${escaped}(?:突然)?浮现在`).test(t)) {
        const ev: BlockingEventInput = {
          title: t.slice(0, 70),
          line,
          enter: [n],
          voice: n in s.sounds ? [n] : []
        };
        if (!firstEvent.has(n)) firstEvent.set(n, ev);
        if (!proof.has(n)) proof.set(n, t.slice(0, 70));
        events.push(ev);
        warnings.push(`${s.scene} 行${line} ${n} 显形待核：已按入画处理，请核对是否为特效/年龄变化并准备对应参考图`);
      }
    }

    if (/快镜头|蒙太奇|特写镜头/.test(t)) {
      warnings.push(`${s.scene} 行${line} 插镜/蒙太奇待核：检测到快镜头/蒙太奇/特写镜头，请核对该句应出镜的主体`);
    }
    if (/闪回|回忆开始|切回|梦境/.test(t)) {
      warnings.push(`${s.scene} 行${line} 时空切换待核：检测到“闪回/回忆/切回/梦境”等词，后续站位按新时空处理，请核对闪回角色与场景参考图`);
      continue;
    }

    for (const rawClause of t.split(/[，。；]/)) {
      const clause = rawClause.trim().replace(/^(?:片刻后|这时|随后|紧接着|突然)/, '');
      if (!clause) continue;
      const rawName = labels.find((label) => clause.startsWith(label));
      if (rawName) {
        subject = aliases[rawName] ?? rawName;
      }
      let tail = clause.slice(rawName?.length ?? 0);
      if (rawName) {
        tail = tail.replace(/^.{0,5}(?:迈步走入|推门而入|推门走入)/, '推门而入');
      }
      if (rawName && subject && PROOF_RE.test(tail)) {
        if (!proof.has(subject)) proof.set(subject, clause);
      }
      if (/传来|来电显示|音箱里|手机那头|署名|听筒/.test(clause)) {
        for (const n of Object.keys(s.sounds)) {
          if (clause.includes(n)) offScreen.add(n);
        }
      }

      const act = ACTION_RE.exec(tail);
      if (!subject) continue;
      const n = subject;
      const ev: BlockingEventInput = { title: clause, line };

      if (act && act[1]) {
        const verb = act[1];
        if (ENTER_EXACT_RE.test(verb)) {
          ev.enter = [n];
        } else if (EXIT_EXACT_RE.test(verb)) {
          ev.exit = [n];
        } else if (verb in POSE_MAP) {
          ev.poses = { [n]: POSE_MAP[verb]! };
        } else if (room && verb.slice(2) in room.spots) {
          ev.to = { [n]: verb.slice(2) };
        } else {
          warnings.push(`${s.scene} 行${line} 站位未定位：“${clause.slice(0, 36)}”未匹配到当前场景布局落点，已沿用上一站位；如需精准定位，可在工程“校订.json”的 layouts/locations 中补充锚点或调整动作描述`);
          continue;
        }
      } else if (room && '办公桌前' in room.spots && /(?:放|拍|摔|搁).*办公桌上/.test(clause)) {
        ev.to = { [n]: '办公桌前' };
        ev.inferred = true;
        warnings.push(`${s.scene} 行${line} 推定${n}靠近办公桌：根据“放/拍/摔/搁到办公桌上”推断站位`);
      } else {
        subject = null;
        continue;
      }

      if (!proof.has(n)) proof.set(n, clause);
      if (!firstEvent.has(n)) firstEvent.set(n, ev);
      events.push(ev);
    }
  }

  const people: BlockingActorInput[] = [];
  const voices: string[] = [];
  const active = new Set<string>();
  const allCandidates = [...new Set([...names, ...Object.keys(s.sounds)])];

  for (const n of allCandidates) {
    const tag = s.sounds[n];
    if (tag && !proof.has(n) && !s.speech.has(n)) {
      voices.push(n);
      if (!offScreen.has(n)) warnings.push(`${s.scene} 仅声待核 ${n}：剧本中该角色只有画外音/声音记录，未检测到入画动作，当前按画外声处理；请确认是否需要其入画（需要则在校订.json补充出场或站位）`);
      continue;
    }
    const initial = firstEvent.get(n);
    if (initial?.enter?.length) {
      if (
        tag &&
        s.dialogue.some(
          ([k, text]) =>
            k < (initial.line ?? 0) &&
            text.startsWith(n) &&
            AUDIO_TAG_RE.test(text.split(/[:：]/, 1)[0] ?? '')
        )
      ) {
        voices.push(n);
      }
      continue;
    }
    let pose = s.moves.some(([, t]) => t.includes(`坐在办公椅上的${n}`)) ? '坐' : '站';
    if (initial?.poses && /坐在|跪在|躺在|趴在/.test(initial.title ?? '')) {
      pose = initial.poses[n] ?? pose;
      const idx = events.indexOf(initial);
      if (idx >= 0) events.splice(idx, 1);
    }
    const actor: BlockingActorInput = { name: n, pose };
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (s.moves.some(([, t]) => new RegExp(`(?:新生|襁褓里的|包被里的|摇篮里的)${escaped}`).test(t))) {
      actor.age = 1;
    }
    if (tag) {
      actor.voice = tag;
      actor.visible = true;
      actor.visualEvidence = proof.get(n) ?? '在场对白';
    }
    if (room) {
      const usedSpots = new Set(people.map((x) => x.at));
      if (people.length === 0 && '办公桌后' in room.spots) {
        actor.at = '办公桌后';
      } else {
        actor.at =
          Object.keys(room.spots).find((k) => k !== '门口' && !usedSpots.has(k)) ??
          room.entry ??
          '门口';
      }
    }
    people.push(actor);
    active.add(n);
  }

  const accepted: BlockingEventInput[] = [];
  for (const ev of events) {
    if (ev.enter?.length) {
      const entry = ev.enter[0]!;
      const n = typeof entry === 'string' ? entry : entry.name;
      if (active.has(n)) continue;
      active.add(n);
      accepted.push(ev);
    } else if (ev.exit?.length) {
      const n = ev.exit[0]!;
      if (!active.has(n)) continue;
      active.delete(n);
      accepted.push(ev);
    } else if (ev.to || ev.poses) {
      const actorName = Object.keys(ev.to ?? ev.poses ?? {})[0];
      if (actorName && !active.has(actorName)) continue;
      accepted.push(ev);
    } else {
      accepted.push(ev);
    }
  }

  return {
    id: `${s.scene}A`,
    ep: s.ep,
    scene: s.scene,
    place: s.place,
    time: s.time,
    location: locationId,
    title: `开场 · ${s.place}`,
    line: s.line,
    formation: room ? '固定' : '对峙',
    actors: people,
    voiceOnly: voices,
    events: accepted
  };
}
