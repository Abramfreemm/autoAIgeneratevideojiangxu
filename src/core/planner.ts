import { readFile, readdir, realpath } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
import type {
  BlockingRevisionConfig,
  CatalogAsset,
  LingjuProjectSummary,
  PlanOptions,
  ProjectPlan,
  ResolvedReference,
  ShotIssue,
  ShotPlan,
  TailFrameCacheEntry,
  VideoModelSpec
} from '../shared/types.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { assertCondition, JiangxuError } from '../shared/errors.ts';
import { extractScriptLinesFromBuffer, runBlockingPreplan } from '../blocking/index.ts';
import { matchAssetSlot, normalizePlaceKey, scanLocalAssets } from './asset-matcher.ts';
import { restoreLocalAssetLabels } from './asset-naming.ts';
import { segmentSceneWithDP } from './segmenter.ts';
import { templatePace, templateSegmentCap } from './rhythm.ts';
import { flashVariants, scopedItemNames, isFlashAsset } from './scope-label.ts';
import { planRevision } from './plan-revision.ts';
import { segmentOccupants, openingState } from '../blocking/flashback.ts';
import { resolveModelForShot } from './model-resolver.ts';
import { compileShotPrompt } from './prompt-compiler.ts';
import { PromptTemplateRegistry } from './templates.ts';
import { formatOverseasScriptDialogue, isDialogueText } from './bilingual.ts';
import { formatEpisodeSelection, parseEpisodeSelection } from '../shared/episodes.ts';

export async function assertPathInsideWorkspace(workspaceRoot: string, relPath: string): Promise<string> {
  const canonicalRoot = await realpath(workspaceRoot);
  const resolved = await realpath(join(canonicalRoot, relPath));
  const rel = relative(canonicalRoot, resolved);
  assertCondition(
    Boolean(rel) && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep),
    'WORKSPACE_ACCESS_DENIED',
    `文件越出工作区边界：${relPath}`
  );
  return resolved;
}

export async function listWorkspaceScripts(workspaceRoot: string): Promise<string[]> {
  const entries = await readdir(workspaceRoot, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && /\.(txt|docx)$/i.test(e.name) && !e.name.startsWith('~'))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export interface BuildPlanContext {
  workspaceRoot: string;
  ownerScope: string;
  options: PlanOptions;
  selectedProject?: LingjuProjectSummary;
  cloudAssets?: CatalogAsset[];
  cloudSyncNotes?: string[];
  modelPool: VideoModelSpec[];
  templates: PromptTemplateRegistry;
  tailFrames?: Map<string, TailFrameCacheEntry>;
  /** Already scanned local assets (binding/extra/plate rebuilds must not re-hash the whole library). */
  localAssets?: CatalogAsset[];
}

export async function buildProjectPlan(ctx: BuildPlanContext): Promise<ProjectPlan> {
  const { workspaceRoot, options, modelPool, templates } = ctx;
  const availableScripts = await listWorkspaceScripts(workspaceRoot);
  assertCondition(
    availableScripts.includes(options.script),
    'INVALID_INPUT',
    `工作区根目录中未找到剧本文件：${options.script}`
  );

  const scriptAbsPath = await assertPathInsideWorkspace(workspaceRoot, options.script);
  const scriptBytes = await readFile(scriptAbsPath);
  const sourceDigest = sha256Hex(scriptBytes);
  const rawLines = extractScriptLinesFromBuffer(scriptBytes, options.script);

  let revisionConfig: BlockingRevisionConfig = {};
  try {
    const revPath = await assertPathInsideWorkspace(workspaceRoot, '校订.json');
    const rawRev = (await readFile(revPath, 'utf8')).replace(/^\uFEFF/, '');
    revisionConfig = JSON.parse(rawRev) as BlockingRevisionConfig;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT' && !(err instanceof JiangxuError)) {
      throw err;
    }
  }

  const blocking = runBlockingPreplan(rawLines, revisionConfig);
  const availableEpisodes = [...new Set(blocking.stages.map((s) => s.ep))].sort((a, b) => a - b);
  const episodeSelection = parseEpisodeSelection(options.episodeSelection);
  let scopedStages = blocking.stages;
  if (episodeSelection) {
    scopedStages = blocking.stages.filter((s) => episodeSelection.includes(s.ep));
    if (scopedStages.length === 0) {
      throw new JiangxuError(
        'INVALID_INPUT',
        `所选生成集数 ${formatEpisodeSelection(episodeSelection)} 不在剧本中；可用集数：${formatEpisodeSelection(availableEpisodes) || '无'}`
      );
    }
  }
  const localAssets = await restoreLocalAssetLabels(
    workspaceRoot,
    ctx.localAssets ?? (await scanLocalAssets(workspaceRoot))
  );
  const cloudAssets = ctx.cloudAssets ?? [];
  const catalog: CatalogAsset[] = [...cloudAssets, ...localAssets];

  const template = templates.getOrDefault(options.templateId);

  // Determine segmentation upper bound based on selected model capabilities
  const preferredModel = options.modelCode
    ? modelPool.find((m) => m.modelCode === options.modelCode)
    : (modelPool.find((m) => m.modelCode === 'happywan-mv') ?? modelPool[0]);

  const modelMaxDuration = preferredModel?.duration.max ?? (options.mode === 'workbench' ? 45 : 15);
  // The selected template owns the reading pace. Whole scenes stay together up
  // to the segment limit, bounded by the selected model's actual capability.
  const pace = templatePace(template);
  const segmentCap = Math.max(4, Math.min(templateSegmentCap(template), modelMaxDuration));

  // Group blocking stages by scene
  const stagesByScene = new Map<string, typeof blocking.stages>();
  for (const stage of scopedStages) {
    const list = stagesByScene.get(stage.scene) ?? [];
    list.push(stage);
    stagesByScene.set(stage.scene, list);
  }

  const shots: ShotPlan[] = [];
  const episodeSegmentCounter = new Map<number, number>();

  // Shot numbers can be reused across projects and revisions. Only the exact
  // predecessor lineage (including owner, prompt, model and references) unlocks a continuation.

  const dialogueLanguage = template.dialogueLanguage ?? (/overseas/i.test(template.id) ? 'en' : 'zh');

  for (const [sceneId, sceneStages] of stagesByScene.entries()) {
    const firstStage = sceneStages[0]!;
    const localizedStages =
      dialogueLanguage === 'en'
        ? sceneStages.map((stage) => ({
            ...stage,
            body: stage.body.map(([lineNo, text]): [number, string] => {
              const en = stage.translations?.[lineNo];
              if (en && isDialogueText(text)) {
                return [lineNo, formatOverseasScriptDialogue(en, text)];
              }
              return [lineNo, text];
            })
          }))
        : sceneStages;
    const groups = segmentSceneWithDP(localizedStages, segmentCap, template);
    const placeKey = normalizePlaceKey(firstStage.place);
    const characterMemory = new Map<string, CatalogAsset>();

    for (let groupIdx = 0; groupIdx < groups.length; groupIdx++) {
      const group = groups[groupIdx]!;
      const shotId = groups.length === 1 ? sceneId : `${sceneId}.${groupIdx + 1}`;
      const segNo = (episodeSegmentCounter.get(firstStage.ep) ?? 0) + 1;
      episodeSegmentCounter.set(firstStage.ep, segNo);

      const source = group.units.map((u) => u.text).join('\n');
      const movementText = group.units
        .filter((u) => /^[△▲]/.test(u.text))
        .map((u) => u.text)
        .join('\n');

      // Do not add a flashback-only person to unrelated groups or carry their coordinates back into the room.
      const { present, flashes, normal } = segmentOccupants(group.units);
      const actorSet = new Set([...present, ...[...flashes.values()].flat()]);
      const listed = firstStage.listed;
      const actors = [...actorSet].sort(
        (a, b) => (listed.includes(a) ? listed.indexOf(a) : 999) - (listed.includes(b) ? listed.indexOf(b) : 999)
      );

      const issues: ShotIssue[] = [];
      const references: ResolvedReference[] = [];
      const manualBindings = options.bindings?.[shotId] ?? {};
      const matchCtx = {
        sceneId,
        shotId,
        timeOfDay: firstStage.timeOfDay,
        movementText,
        allActorsInShot: actors,
        manualBindings,
        characterMemory,
        colors: blocking.colors
      };
      const addMatchedReference = (res: ReturnType<typeof matchAssetSlot>): void => {
        if (res.issue) {
          if (options.allowMissingAssets) {
            issues.push({
              code: res.issue.code,
              severity: 'warning',
              message: `${res.issue.message}（已允许缺图继续，已跳过该参考图）`,
              slotKey: res.reference.slotKey
            });
            return;
          }
          references.push(res.reference);
          issues.push({
            code: res.issue.code,
            severity: 'error',
            message: res.issue.message,
            slotKey: res.reference.slotKey
          });
          return;
        }
        references.push(res.reference);
      };

      // A character can have both a normal and an insert-only look in one generation group.
      for (const name of actors) {
        const slot = `人物·${name}`;
        const manual = manualBindings[slot];
        const old = manual && catalog.find((a) => a.refKey === manual);
        const oldInsert = Boolean(old && isFlashAsset(old));
        const versions = flashVariants(catalog, sceneId, name);
        const indices = [...flashes].filter(([, names]) => names.includes(name)).map(([idx]) => idx);
        const dedicated = indices.filter(
          (idx) => versions.includes(idx) || Boolean(manualBindings[`${slot}（闪回${idx}）`])
        );
        if (present.has(name) || !dedicated.length) {
          const liveActions = group.units
            .filter((u) => !u.stage.inserts?.[u.line] && /^[△▲]/.test(u.text))
            .map((u) => u.text)
            .join('\n');
          addMatchedReference(
            matchAssetSlot('character', name, catalog, {
              ...matchCtx,
              flashIndex: null,
              movementText: liveActions,
              manualBindings: oldInsert ? { ...manualBindings, [slot]: '' } : manualBindings
            })
          );
        }
        for (const index of dedicated) {
          const key = `${slot}（闪回${index}）`;
          // A historic manual link can migrate to an insert only if its original label explicitly agrees.
          const previous = old && oldInsert && flashVariants([old], sceneId, name).includes(index) ? manual : undefined;
          const insert = matchAssetSlot('character', name, catalog, {
            ...matchCtx,
            flashIndex: index,
            manualBindings:
              previous && !(key in manualBindings) ? { ...manualBindings, [key]: previous } : manualBindings,
            movementText: group.units
              .filter((u) => u.stage.inserts?.[u.line]?.index === index)
              .map((u) => u.text)
              .join('\n')
          });
          insert.reference.state = [`闪回${index}`, insert.reference.state].filter(Boolean).join(' · ');
          addMatchedReference(insert);
        }
      }
      // Scene and item evidence still comes from visual actions, not a mention inside dialogue.
      const flashIndex = !normal && flashes.size === 1 ? [...flashes.keys()][0]! : null;
      const environment = { ...matchCtx, flashIndex };
      addMatchedReference(matchAssetSlot('scene', placeKey || firstStage.place, catalog, environment));
      for (const itemName of scopedItemNames(catalog, sceneId, movementText)) {
        addMatchedReference(matchAssetSlot('item', itemName, catalog, environment));
      }

      // 4. Explicit cloud reference images named after sceneId or shotId
      const matchingRefs = new Set(
        cloudAssets
          .filter(
            (a) => a.kind === 'reference' && [shotId, sceneId, `${shotId}参考`, `${sceneId}参考`].includes(a.label)
          )
          .map((a) => a.baseName)
      );
      for (const refName of matchingRefs) {
        addMatchedReference(matchAssetSlot('reference', refName, catalog, matchCtx));
      }

      // 5. User-added extra references
      for (const extraKey of options.extras?.[shotId] ?? []) {
        const extraAsset = catalog.find((a) => a.refKey === extraKey);
        if (!extraAsset) {
          issues.push({
            code: 'EXTRA_ASSET_INVALID',
            severity: 'error',
            message: `补充参考图已失效：${extraKey}`
          });
        }
        references.push({
          slotKey: `补充·${extraAsset?.label ?? extraKey}`,
          kind: extraAsset?.kind ?? 'reference',
          name: extraAsset?.baseName ?? extraKey,
          label: extraAsset?.label ?? extraKey,
          source: extraAsset?.source ?? 'local',
          refKey: extraKey,
          assetId: extraAsset?.id,
          url: extraAsset?.url,
          localPath: extraAsset?.localPath,
          digest: extraAsset?.digest,
          confidence: extraAsset ? 'manual' : 'missing',
          choices: [],
          locked: true,
          extra: true
        });
      }

      // Optional local Blender output: re-use only when the geometry and file both still match.
      const firstUnit = group.units[0]!;
      const opening = firstUnit.stage;
      const primaryStage = openingState(opening, firstUnit.line, blocking.lead);
      const plate = options.blockingPlates?.[shotId];
      if (plate) {
        let valid = plate.layoutDigest === sha256Hex([primaryStage.positions, blocking.colors]);
        if (valid) {
          try {
            const file = await assertPathInsideWorkspace(workspaceRoot, plate.relativePath);
            valid = sha256Hex(await readFile(file)) === plate.digest;
          } catch {
            valid = false;
          }
        }
        references.push({
          kind: 'blocking_plate',
          slotKey: '调度·站位净图',
          label: '站位净图',
          name: '白模',
          refKey: plate.relativePath,
          localPath: valid ? plate.relativePath : undefined,
          digest: valid ? plate.digest : undefined,
          source: 'local',
          confidence: valid ? 'manual' : 'missing',
          locked: true,
          choices: []
        });
        if (!valid)
          issues.push({
            code: 'EXTRA_ASSET_INVALID',
            severity: 'error',
            message: '站位变化或净图不可用，请重新渲染或移除白模'
          });
      }

      // Same-scene tail always comes after the plate, in the final reference slot.
      const priorUnit = groups[groupIdx - 1]?.units.at(-1);
      const priorSpace = priorUnit?.stage.inserts?.[priorUnit.line]?.index ?? null;
      const nextSpace = opening.inserts?.[firstUnit.line]?.index ?? null;
      const previousShot = groupIdx > 0 && priorSpace === nextSpace ? shots.at(-1) : undefined;
      if (previousShot && options.mode === 'workbench') {
        const candidate = ctx.tailFrames?.get(previousShot.lineage);
        const cachedTail =
          candidate?.lineage === previousShot.lineage && candidate.sourceShotId === previousShot.id
            ? candidate
            : undefined;
        let tailDigest = cachedTail?.digest;
        if (cachedTail) {
          try {
            const absTail = await assertPathInsideWorkspace(workspaceRoot, cachedTail.relativePath);
            const currentDigest = sha256Hex(await readFile(absTail));
            if (currentDigest !== cachedTail.digest) {
              issues.push({
                code: 'TAIL_FRAME_MODIFIED',
                severity: 'error',
                message: `${previousShot.id} 尾帧文件已被修改，请重新执行“核对任务”→“提取续接尾帧并上传”`
              });
            }
            tailDigest = currentDigest;
          } catch {
            issues.push({
              code: 'WAITING_TAIL_FRAME',
              severity: 'error',
              message: `等待 ${previousShot.id} 的成片尾帧：请先生成前段并执行“核对任务”→“提取续接尾帧并上传”后重新编排`
            });
          }
        } else {
          issues.push({
            code: 'WAITING_TAIL_FRAME',
            severity: 'error',
            message: `等待 ${previousShot.id} 的成片尾帧：请先生成前段并执行“核对任务”→“提取续接尾帧并上传”后重新编排`
          });
        }

        references.push({
          slotKey: `尾帧·${previousShot.id}`,
          kind: 'tail_frame',
          name: `${previousShot.id} 尾帧`,
          label: cachedTail?.nextShotId ? `${cachedTail.nextShotId}-尾帧` : `尾帧·${previousShot.id}`,
          source: 'tail_frame',
          refKey: cachedTail?.uploadedUrl ?? cachedTail?.relativePath ?? '',
          url: cachedTail?.uploadedUrl,
          assetId: cachedTail?.referenceAssetTaskId,
          localPath: cachedTail?.relativePath,
          digest: tailDigest,
          confidence: cachedTail ? 'exact' : 'missing',
          choices: [],
          locked: true,
          sourceTaskId: cachedTail?.sourceTaskId
        });
      }

      // Check blocking status, duration limits & duplicate images
      if (group.units.some((u) => u.stage.status === '待修')) {
        issues.push({
          code: 'BLOCKING_REVIEW_REQUIRED',
          severity: 'error',
          message: '该段存在待修站位：请检查“读本复核”或工程“校订.json”，修正后重新编排'
        });
      }
      if (group.estimatedSeconds > segmentCap) {
        issues.push({
          code: 'BEAT_TOO_LONG',
          severity: 'error',
          message: `本段估算时长 ${group.estimatedSeconds}s 超出单段上限 ${segmentCap}s（按原文${pace.hint}自动计算）：请拆分本段或更换支持更长时长的模型`
        });
      }

      const resolvedMediaIds = references
        .filter((r) => Boolean(r.url || r.localPath))
        .map((r) => r.url ?? r.digest ?? r.localPath);
      if (new Set(resolvedMediaIds).size !== resolvedMediaIds.length) {
        issues.push({
          code: 'DUPLICATE_ASSET',
          severity: 'error',
          message: '多个参考槽位指向了完全相同的图片：请更换或移除重复参考图'
        });
      }

      // Model resolution & prompt compilation
      const desiredProfile = {
        modelCode: options.modelCode || (options.mode === 'workbench' ? preferredModel?.modelCode : undefined),
        aspectRatio: options.aspectRatio || template.aspectRatio || '9:16',
        resolution: options.resolution || (options.mode === 'workbench' ? '480p' : '720p'),
        sound: options.sound ?? 'on',
        amount: 1
      };

      // First compile with provisional modelCode to measure prompt length.
      // No 30/45s ladder: rhythm rules keep every shot to 1.5–5s and pick the shortest supported model duration.
      const provisionalModelCode = desiredProfile.modelCode ?? preferredModel?.modelCode ?? '';
      const provisionalDuration = Math.max(1, Math.ceil(group.estimatedSeconds));
      const provisionalPrompt = compileShotPrompt({
        mode: options.mode,
        template,
        modelCode: provisionalModelCode,
        heading: firstStage.heading,
        duration: provisionalDuration,
        references,
        positions: primaryStage.positions,
        voiceOnly: primaryStage.voiceOnly,
        source,
        beats: group.beats,
        hasPreviousInScene: Boolean(previousShot),
        customStyle: options.customStyle
      });

      const resolvedModel = resolveModelForShot(
        modelPool,
        group.estimatedSeconds,
        references.length,
        provisionalPrompt.prompt.length,
        desiredProfile
      );

      if (modelPool.length > 0 && !resolvedModel) {
        issues.push({
          code: 'NO_COMPATIBLE_MODEL',
          severity: 'error',
          message: `未找到同时满足时长(${group.estimatedSeconds}s)、图数(${references.length})及规格(${desiredProfile.aspectRatio}/${desiredProfile.resolution})的视频模型：请调整模型/时长/分辨率/画幅，或绑定至少一张参考图`
        });
      }

      const finalModelCode = resolvedModel?.model.modelCode ?? '';
      const finalModelName = resolvedModel?.model.name ?? (modelPool.length ? '无匹配模型' : '待联网获取模型');
      const finalDuration = resolvedModel?.duration ?? provisionalDuration;
      const finalParams = resolvedModel?.params ?? {};

      const compiled = compileShotPrompt({
        mode: options.mode,
        template,
        modelCode: finalModelCode,
        heading: firstStage.heading,
        duration: finalDuration,
        references,
        positions: primaryStage.positions,
        voiceOnly: primaryStage.voiceOnly,
        source,
        beats: group.beats,
        hasPreviousInScene: Boolean(previousShot),
        customStyle: options.customStyle
      });

      const baseDigest = sha256Hex([
        compiled.prefix,
        compiled.direction,
        references.map((r) => [r.slotKey, r.refKey, r.digest])
      ]);
      const savedEdit = options.edits?.[shotId];
      const editValid = Boolean(savedEdit && savedEdit.baseDigest === baseDigest);
      if (savedEdit && !editValid) {
        issues.push({
          code: 'EDIT_NEEDS_REVIEW',
          severity: 'error',
          message: '配图、站位、原文或模板变化。旧手工稿已保留；请在「编辑分镜」比较并保存确认，再核价。'
        });
      }
      const finalDirection = editValid ? savedEdit!.direction : compiled.direction;
      const finalPrefix = editValid && savedEdit!.prefix !== undefined ? savedEdit!.prefix : compiled.prefix;
      const finalSource = editValid && savedEdit!.source !== undefined ? savedEdit!.source : source;
      const finalPrompt = `${finalPrefix}\n${finalDirection}`;

      if (resolvedModel && finalPrompt.length > resolvedModel.model.promptMaxLength) {
        issues.push({
          code: 'PROMPT_TOO_LONG',
          severity: 'error',
          message: `提示词长度 ${finalPrompt.length} 超过模型上限 ${resolvedModel.model.promptMaxLength}：请缩短分镜正文或更换模板`
        });
      }

      const lineage = sha256Hex([
        ctx.ownerScope,
        sceneId,
        shotId,
        finalPrompt,
        references.map((r) => [r.refKey, r.digest]),
        finalModelCode,
        finalDuration,
        finalParams
      ]);

      shots.push({
        id: shotId,
        episode: firstStage.ep,
        segmentNo: segNo,
        scene: sceneId,
        heading: firstStage.heading,
        place: firstStage.place,
        timeOfDay: firstStage.timeOfDay,
        source: finalSource,
        beats: group.beats,
        estimatedSeconds: group.estimatedSeconds,
        duration: finalDuration,
        modelCode: finalModelCode,
        modelName: finalModelName,
        modelParams: finalParams,
        references,
        prefix: finalPrefix,
        direction: finalDirection,
        prompt: finalPrompt,
        baseDigest,
        axisSummary: compiled.axisSummary,
        positions: primaryStage.positions,
        voiceOnly: primaryStage.voiceOnly,
        lineage,
        previousShotId: previousShot?.id,
        previousLineage: previousShot?.lineage,
        issues
      });
    }
  }

  const planKey = sha256Hex([sourceDigest, revisionConfig, '1.0.0', episodeSelection ?? 'all']).slice(0, 16);
  const revision = planRevision(
    {
      workspaceRoot,
      ownerScope: ctx.ownerScope,
      selectedProject: ctx.selectedProject,
      scriptName: options.script,
      sourceDigest,
      planKey,
      templateVersion: template.version,
      shots,
      assetsCatalog: catalog,
      colors: blocking.colors
    },
    options
  );

  return {
    schemaVersion: 1,
    revision,
    planKey,
    workspaceRoot,
    scriptName: options.script,
    sourceDigest,
    mode: options.mode,
    templateId: template.id,
    templateVersion: template.version,
    ownerScope: ctx.ownerScope,
    selectedProject: ctx.selectedProject,
    snippetStrategy: options.snippetStrategy ?? 'episode',
    shots,
    assetsCatalog: catalog,
    colors: blocking.colors,
    blockingReport: [...(ctx.cloudSyncNotes ?? []), blocking.reportMarkdown].filter(Boolean).join('\n'),
    syncNotes: ctx.cloudSyncNotes ?? [],
    createdAt: Date.now(),
    availableEpisodes,
    episodeSelection
  };
}
