import type {
  ActorPosition,
  BlockingRevisionConfig,
  BlockingShotInput,
  BlockingStageState,
  RoomTemplate
} from '../shared/types.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { JiangxuError } from '../shared/errors.ts';
import { splitBilingualPairs } from '../core/bilingual.ts';
import {
  CAST_LINE_RE,
  EPISODE_LINE_RE,
  inferRoomTemplateName,
  inspectScene,
  normalizeLocationName,
  parseScenes,
  planSceneShot,
  rankCast
} from './parser.ts';
import { lockPalette } from './palette.ts';
import { PRESET_ROOMS, placeInRoom } from './rooms.ts';
import { expandTimeline } from './timeline.ts';
import { arrangeFormation } from './layout.ts';
import { separateFlashCast } from './flashback.ts';

export interface BlockingPreplanResult {
  lead: string;
  main: string[];
  colors: Record<string, string>;
  stages: BlockingStageState[];
  warnings: string[];
  reportMarkdown: string;
  sceneCount: number;
  episodeCount: number;
}

export function runBlockingPreplan(rawLines: string[], config: BlockingRevisionConfig = {}): BlockingPreplanResult {
  const warnings: string[] = [];
  const aliases = config.aliases ?? {};
  const scenes = parseScenes(rawLines, warnings);

  let prevListed: Record<string, string> = {};
  for (const s of scenes) {
    prevListed = inspectScene(s, prevListed, aliases, warnings);
  }

  const ranked = rankCast(scenes);
  const lead = config.lead ?? ranked[0] ?? '待定主角';
  if (!config.lead) {
    warnings.push(`按出场与对白频次推定主角 ${lead}，请核对人物小传`);
  } else if (ranked[0] && lead !== ranked[0]) {
    warnings.push(`沿用锁定主角 ${lead}，自动首选 ${ranked[0]}`);
  }

  const main = [...new Set([lead, ...(config.main ?? ranked.slice(0, 8))])];
  const rooms = new Map<string, RoomTemplate>();
  const baseShots: BlockingShotInput[] = [];
  const defaultScenes = new Set<string>();
  const inserts = new Map<string, NonNullable<BlockingStageState['inserts']>>();
  const sceneIdCounter = new Map<string, number>();

  for (const s of scenes) {
    const normName = config.scenePlaces?.[s.scene] ?? normalizeLocationName(s.place, config.places);
    const locationId = 'L' + sha256Hex(normName).slice(0, 12);
    const configuredLayout = config.layouts?.[normName] ?? inferRoomTemplateName(normName);
    const roomSpec: RoomTemplate | undefined =
      typeof configuredLayout === 'string' ? PRESET_ROOMS[configuredLayout] : configuredLayout;

    // Establish the present-day staging without running a flashback's movement through the room timeline.
    const flash = separateFlashCast(s, aliases);
    const explicit = config.shots?.[`${s.scene}A`];
    const separate = flash.lines.size > 0 && !explicit?.actors && !explicit?.events;
    const live = separate
      ? {
          ...s,
          moves: s.moves.filter(([line]) => !flash.lines.has(line)),
          listed: Object.fromEntries(Object.entries(s.listed).filter(([n]) => !flash.only.has(n))),
          sounds: Object.fromEntries(Object.entries(s.sounds).filter(([n]) => !flash.only.has(n)))
        }
      : s;
    if (separate) {
      inserts.set(
        s.scene,
        Object.fromEntries(
          [...flash.lines].map(([line, index]) => [line, { index, names: flash.casts.get(index) ?? [] }])
        )
      );
      warnings.push(`${s.scene} 编号闪回独立核对出镜人物与妆造，不改变现实场地站位。`);
    }
    const shot = planSceneShot(live, locationId, roomSpec, ranked, aliases, warnings);
    const count = (sceneIdCounter.get(s.scene) ?? 0) + 1;
    sceneIdCounter.set(s.scene, count);
    shot.id = `${s.scene}A${count > 1 ? count : ''}`;

    const shotOverride = config.shots?.[shot.id];
    if (shotOverride) {
      Object.assign(shot, shotOverride);
    }

    const totalEntrants = shot.actors.length + (shot.events ?? []).reduce((sum, e) => sum + (e.enter?.length ?? 0), 0);

    if (roomSpec && totalEntrants <= Object.keys(roomSpec.spots).length) {
      rooms.set(locationId, roomSpec);
    } else if (roomSpec) {
      warnings.push(
        `${s.scene} 场景布局落点不足：预设房间锚点不够容纳本场人物，已改用自动阵型；可在“校订.json”的 layouts 中增加锚点`
      );
      shot.location = `${locationId}-overflow`;
      shot.formation = '对峙';
    } else {
      warnings.push(
        `场景布局待补 ${normName}：该场景没有预置 2D 站位模板，已使用自动阵型（这与缺少场景参考图无关）；如需更精准站位，可在“校订.json”的 layouts 中补充该场景布局`
      );
    }

    if (
      !roomSpec &&
      !shotOverride?.formation &&
      !shotOverride?.actors &&
      !shotOverride?.events &&
      !shotOverride?.anchors &&
      !shotOverride?.continueFrom &&
      !shotOverride?.inheritCast &&
      shot.formation === '对峙'
    )
      defaultScenes.add(s.scene);
    baseShots.push(shot);
  }

  const { shots: expanded, warnings: timelineWarnings } = expandTimeline(baseShots, aliases, new Set(rooms.keys()));
  warnings.push(...timelineWarnings);

  const palette = lockPalette(lead, main, expanded, aliases, config.cast);

  const history = new Map<string, BlockingShotInput>();
  const seenStates = new Map<string, string>();
  const positionedByScene = new Map<
    string,
    Array<{
      shot: BlockingShotInput;
      status: BlockingStageState['status'];
      positions: Record<string, ActorPosition>;
    }>
  >();

  for (const s of expanded) {
    let status: BlockingStageState['status'] = '待修';
    const positions: Record<string, ActorPosition> = {};
    try {
      if (s.actors.length === 0) {
        status = '无实体';
      } else {
        const previous = s.continueFrom ? history.get(s.continueFrom) : undefined;
        let working = s;
        const room = rooms.get(s.location);
        if (room) {
          if (working.continueFrom && !previous) {
            warnings.push(`${working.id} 前段不可用，按命名落点独立恢复`);
            working = { ...working, continueFrom: undefined };
          }
          working = placeInRoom(working, previous, room, warnings).shot;
        }
        const arranged = arrangeFormation(working, palette.lead, previous, { humanCenter: defaultScenes.has(s.scene) });
        history.set(arranged.id, arranged);

        for (const a of arranged.actors) {
          positions[a.name] = {
            x: Number((a.x ?? 0).toFixed(2)),
            y: Number((a.y ?? 0).toFixed(2)),
            z: Number((a.z ?? 0).toFixed(2)),
            angle: a.angle ?? 0,
            pose: a.pose ?? '站',
            at: a.at
          };
        }

        const stateHash = sha256Hex({
          location: arranged.location,
          positions
        }).slice(0, 16);
        status = seenStates.has(stateHash) ? '复用' : '独立';
        if (!seenStates.has(stateHash)) seenStates.set(stateHash, arranged.id);
      }
    } catch (err) {
      status = '待修';
      warnings.push(`${s.id} 排位异常：${err instanceof Error ? err.message : String(err)}`);
    }

    const list = positionedByScene.get(s.scene) ?? [];
    list.push({ shot: s, status, positions });
    positionedByScene.set(s.scene, list);
  }

  // Bind script body lines back to each state within its scene (mirroring block.py)
  const stages: BlockingStageState[] = [];
  for (const scene of scenes) {
    const states = positionedByScene.get(scene.scene) ?? [];
    if (!states.length) {
      throw new JiangxuError('BLOCKING_ERROR', `缺少场次站位：${scene.scene}`);
    }
    const listedNames = Object.keys(scene.listed);
    const bodies: Array<Array<[number, string]>> = states.map(() => []);
    const { primary, translations } = splitBilingualPairs(scene.rawBody);

    for (const [lineNo, text] of primary.slice(1)) {
      if (!text || CAST_LINE_RE.test(text) || EPISODE_LINE_RE.test(text)) continue;
      let targetIdx = 0;
      for (let j = 0; j < states.length; j++) {
        const stateLine = states[j]!.shot.line;
        if (stateLine > 0 && stateLine <= lineNo) {
          targetIdx = j;
        }
      }
      bodies[targetIdx]!.push([lineNo, text]);
    }

    for (let i = 0; i < states.length; i++) {
      const entry = states[i]!;
      const body = bodies[i]!;
      if (body.length === 0) continue;
      const inferred = Boolean(entry.shot.inferred) || (i > 0 && states[i - 1]!.shot.line === entry.shot.line);
      const stageTranslations: Record<number, string> = {};
      for (const [lineNo] of body) {
        const en = translations.get(lineNo);
        if (en) stageTranslations[lineNo] = en;
      }

      stages.push({
        id: entry.shot.id,
        ep: scene.ep,
        scene: scene.scene,
        heading: scene.heading,
        place: entry.shot.place || scene.place,
        timeOfDay: scene.time,
        line: entry.shot.line,
        listed: listedNames,
        present: entry.shot.actors.map((a) => a.name),
        voiceOnly: entry.shot.voiceOnly,
        status: entry.status,
        positions: entry.positions,
        before: i > 0 ? states[i - 1]!.positions : undefined,
        transitionLine: i > 0 ? entry.shot.line : undefined,
        inserts: inserts.get(scene.scene),
        body,
        translations: Object.keys(stageTranslations).length ? stageTranslations : undefined,
        inferred
      });
    }
  }

  if (stages.length === 0) {
    throw new JiangxuError('SCRIPT_PARSE_ERROR', '场头下未找到可编排的正文内容');
  }

  const uniqueWarnings = [...new Set(warnings)];
  const reportMarkdown = [
    '# 读本复核',
    '',
    '> 这里是剧本解析与站位预排的提示，不等于缺图/尾帧等阻塞；真正影响核价生成的阻塞项请看“问题镜头清单”。',
    '',
    '## 术语说明',
    '- 仅声待核：该角色在剧本中只有画外音/声音记录、没有检测到入画动作，当前按画外声处理；请确认是否需要其入画。',
    '- 待补布局：该场景没有预设的 2D 站位模板，插件改用自动阵型；这不是缺少场景参考图。',
    '- 未定位：动作描述未匹配到当前场景布局的锚点，已沿用上一站位；需要精准站位可在“校订.json”补充布局。',
    '- 核对时空切换：检测到闪回/回忆/切回/梦境等词，提示核对时空切换后的角色与场景参考图。',
    '',
    '## 提示记录',
    ...(uniqueWarnings.length ? uniqueWarnings.map((w) => `- ${w}`) : ['- 无异常提示'])
  ].join('\n');

  return {
    lead: palette.lead,
    main: palette.main,
    colors: palette.cast,
    stages,
    warnings: uniqueWarnings,
    reportMarkdown,
    sceneCount: scenes.length,
    episodeCount: new Set(scenes.map((s) => s.ep)).size
  };
}

export { extractScriptLines, extractScriptLinesFromBuffer } from './docx.ts';
export { PRESET_ROOMS } from './rooms.ts';
