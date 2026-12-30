import { readFile, lstat, readdir } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative } from 'node:path';
import type { AssetKind, CatalogAsset } from '../shared/types.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { extractScriptLinesFromBuffer, runBlockingPreplan } from '../blocking/index.ts';
import { parseAssetLabel, scanLocalAssets } from './asset-matcher.ts';
import {
  ALL_SCENES_MARK,
  normalizeEntityKey,
  normalizePlaceKey,
  parseAssetScope,
  timeEvidence
} from './scope-label.ts';

export interface NamingScene {
  id: string;
  place: string;
  timeOfDay: string;
  listed: string[];
  present: string[];
  text: string;
}

export type AssetNamingStatus = 'rename' | 'unchanged' | 'skipped' | 'conflict';

export interface AssetNamingItem {
  relativePath: string;
  newRelativePath: string;
  kind: AssetKind;
  oldName: string;
  newName: string;
  uploadName: string;
  scenes: string[];
  sceneLabel: string;
  sha256: string;
  status: AssetNamingStatus;
  warnings: string[];
}

export interface AssetNamingReport {
  workspaceRoot: string;
  scriptName: string;
  scriptDigest: string;
  digest: string;
  scenes: NamingScene[];
  total: number;
  rename: number;
  unchanged: number;
  skipped: number;
  conflicts: number;
  warnings: string[];
  items: AssetNamingItem[];
}

const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f]/g;
const CATEGORY_PREFIX = /^(?:角色|人物|场景|道具|物品|生物|参考)(?:图(?:片)?)?\s*\d*\s*[-_：:]\s*/i;

function safeScriptPath(workspaceRoot: string, scriptName: string): string {
  const abs = join(workspaceRoot, scriptName);
  const rel = relative(workspaceRoot, abs);
  if (!scriptName || isAbsolute(rel) || rel.startsWith('..') || IMAGE_EXT.test(scriptName)) {
    throw new Error(`剧本路径不在工程目录内：${scriptName}`);
  }
  return abs;
}

function mergeScenes(stages: ReturnType<typeof runBlockingPreplan>['stages']): NamingScene[] {
  const byId = new Map<string, NamingScene>();
  const scenes: NamingScene[] = [];
  for (const stage of stages) {
    let scene = byId.get(stage.scene);
    if (!scene) {
      scene = {
        id: stage.scene,
        place: stage.place,
        timeOfDay: stage.timeOfDay,
        listed: [],
        present: [],
        text: ''
      };
      byId.set(stage.scene, scene);
      scenes.push(scene);
    }
    for (const name of stage.listed) if (!scene.listed.includes(name)) scene.listed.push(name);
    for (const name of stage.present) if (!scene.present.includes(name)) scene.present.push(name);
    scene.text += `\n${stage.body.map(([, text]) => text).join('\n')}`;
  }
  return scenes;
}

function expandScopes(scopes: string[], sceneOrder: Map<string, number>, scenes: NamingScene[]) {
  const selected = new Set<string>();
  const unknown: string[] = [];
  for (const scope of scopes) {
    const [startId, endId] = scope.split('!');
    const start = sceneOrder.get(startId!);
    const end = endId ? sceneOrder.get(endId) : start;
    if (start === undefined || end === undefined) {
      unknown.push(scope);
      continue;
    }
    for (let i = Math.min(start, end); i <= Math.max(start, end); i++) selected.add(scenes[i]!.id);
  }
  return { scenes: [...selected], unknown };
}

/** Compact, script-order scene scope. Consecutive runs use "！"; runs are space separated. */
function formatScenes(sceneIds: string[], sceneOrder: Map<string, number>): string {
  const indices = [...new Set(sceneIds)]
    .map((id) => [id, sceneOrder.get(id)] as const)
    .filter((entry): entry is readonly [string, number] => entry[1] !== undefined)
    .sort((a, b) => a[1] - b[1]);
  if (!indices.length) return '';
  const runs: Array<[number, number]> = [];
  for (const [, index] of indices) {
    const last = runs.at(-1);
    if (last && index === last[1] + 1) last[1] = index;
    else runs.push([index, index]);
  }
  return runs
    .map(([start, end]) =>
      start === end
        ? indices.find(([, i]) => i === start)![0]
        : `${indices.find(([, i]) => i === start)![0]}！${indices.find(([, i]) => i === end)![0]}`
    )
    .join(' ');
}

function splitMainAndState(parsed: ReturnType<typeof parseAssetLabel>, kind: AssetKind) {
  let main = parsed.baseName.trim().replace(CATEGORY_PREFIX, '');
  const attributes: string[] = [];
  if (kind === 'scene') {
    const spaced = /^(.+?)\s+·\s+(.+)$/.exec(main);
    if (spaced) {
      main = spaced[1]!.trim();
      attributes.push(...spaced[2]!.split(/\s*·\s*/));
    }
  }
  if (parsed.state) attributes.push(...parsed.state.split(/\s*·\s*/));
  const state = [...new Set(attributes.map((part) => part.trim()).filter((part) => part && part !== main))];
  return { main: main || parsed.baseName.trim(), state };
}

function inferSceneIds(asset: CatalogAsset, main: string, state: string[], scenes: NamingScene[]): string[] {
  if (asset.kind === 'character') {
    const key = normalizeEntityKey(main);
    if (!key) return [];
    return scenes
      .filter((scene) => [...scene.listed, ...scene.present].some((name) => normalizeEntityKey(name) === key))
      .map((scene) => scene.id);
  }
  if (asset.kind === 'scene') {
    const key = normalizePlaceKey(main);
    if (!key) return [];
    const groups = new Map<string, { place: string; scenes: NamingScene[] }>();
    for (const scene of scenes) {
      const place = normalizePlaceKey(scene.place);
      if (!place) continue;
      if (!(place === key || place.includes(key) || key.includes(place))) continue;
      const group = groups.get(place) ?? { place: scene.place, scenes: [] };
      group.scenes.push(scene);
      groups.set(place, group);
    }
    const exact = groups.get(key);
    const chosen = exact ?? [...groups.values()].sort((a, b) => b.scenes.length - a.scenes.length)[0];
    if (!chosen) return [];
    const look = state.join('·');
    return chosen.scenes.filter((scene) => !look || timeEvidence(look, scene.timeOfDay) >= 0).map((scene) => scene.id);
  }
  if (asset.kind === 'item') {
    const key = normalizeEntityKey(main);
    if (key.length < 2) return [];
    return scenes.filter((scene) => normalizeEntityKey(scene.text).includes(key)).map((scene) => scene.id);
  }
  return [];
}

function sanitizePart(part: string): string {
  return part.normalize('NFKC').replace(ILLEGAL, ' ').replace(/\s+/g, ' ').trim();
}

function commonValue(values: string[]): string | undefined {
  const unique = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  return unique.length === 1 ? unique[0] : undefined;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (char === ',' && !quoted) {
      cells.push(cell);
      cell = '';
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

/** Recover exact old scopes when a previous naming run replaced them with the ※ short name. */
async function readNamingRestoreMap(workspaceRoot: string): Promise<Map<string, string>> {
  const dir = join(workspaceRoot, '匠序', '资产命名');
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith('.csv')).sort();
  } catch {
    return new Map();
  }
  const latest = names.at(-1);
  if (!latest) return new Map();
  const csv = await readFile(join(dir, latest), 'utf8');
  const restore = new Map<string, string>();
  for (const line of csv.split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue;
    const [oldPath, newPath] = parseCsvLine(line);
    if (!oldPath || !newPath) continue;
    restore.set(newPath, basename(oldPath, extname(oldPath)));
  }
  return restore;
}

export async function buildAssetNamingPlan(workspaceRoot: string, scriptName: string): Promise<AssetNamingReport> {
  const scriptAbs = safeScriptPath(workspaceRoot, scriptName);
  const scriptBytes = await readFile(scriptAbs);
  const scriptDigest = sha256Hex(scriptBytes);
  const lines = extractScriptLinesFromBuffer(scriptBytes, scriptName);
  const blocking = runBlockingPreplan(lines);
  const scenes = mergeScenes(blocking.stages);
  const sceneOrder = new Map(scenes.map((scene, index) => [scene.id, index]));
  const assets = (await scanLocalAssets(workspaceRoot)).filter((asset) => asset.kind !== 'reference');
  const restoreLabels = await readNamingRestoreMap(workspaceRoot);

  const items: AssetNamingItem[] = [];
  const warnings: string[] = [];
  for (const asset of assets) {
    const localPath = asset.localPath;
    if (!localPath) continue;
    const restoredLabel = asset.label.startsWith(ALL_SCENES_MARK) ? restoreLabels.get(localPath) : undefined;
    const labelForPlan = restoredLabel ?? asset.label;
    const parsed = parseAssetLabel(labelForPlan, asset.kind);
    let { main, state } = splitMainAndState(parsed, asset.kind);
    const scope = parseAssetScope(labelForPlan);
    let sceneIds: string[] = [];
    let prefix = '';
    let explicit = false;
    if (scope) {
      const expanded = expandScopes(scope.scopes, sceneOrder, scenes);
      if (expanded.unknown.length) {
        warnings.push(`${asset.localPath}：旧场次前缀无法在剧本中解析（${expanded.unknown.join('、')}）`);
      }
      if (expanded.scenes.length) {
        sceneIds = expanded.scenes;
        explicit = true;
        prefix = formatScenes(sceneIds, sceneOrder);
      }
    }
    if (!prefix) {
      sceneIds = inferSceneIds(asset, main, state, scenes);
      prefix = formatScenes(sceneIds, sceneOrder);
    }
    const warningsForItem: string[] = [];
    if (asset.label.startsWith(ALL_SCENES_MARK) && !restoredLabel) {
      warningsForItem.push('无法恢复 ※ 名称的原始场次，保留原名');
      items.push({
        relativePath: localPath,
        newRelativePath: localPath,
        kind: asset.kind,
        oldName: asset.label,
        newName: asset.label,
        uploadName: asset.label,
        scenes: [],
        sceneLabel: '',
        sha256: asset.digest ?? '',
        status: 'skipped',
        warnings: warningsForItem
      });
      continue;
    }
    if (!explicit && prefix) {
      // Do not scope a name that the script also uses as a prefix of other
      // characters/places; scoping it would break the fuzzy match it had before.
      const key =
        asset.kind === 'scene' ? normalizePlaceKey(main) : asset.kind === 'character' ? normalizeEntityKey(main) : '';
      const related =
        key.length >= 2
          ? scenes.filter((scene) => {
              if (asset.kind === 'character')
                return [...scene.listed, ...scene.present].some((name) => normalizeEntityKey(name).includes(key));
              if (asset.kind === 'scene') return normalizePlaceKey(scene.place).includes(key);
              return false;
            })
          : [];
      if (related.length > sceneIds.length) {
        warningsForItem.push('剧本中还有包含该名称的其他角色/地点，保留原名以免缩小匹配范围');
        items.push({
          relativePath: localPath,
          newRelativePath: localPath,
          kind: asset.kind,
          oldName: asset.label,
          newName: asset.label,
          uploadName: asset.label,
          scenes: sceneIds,
          sceneLabel: prefix,
          sha256: asset.digest ?? '',
          status: 'skipped',
          warnings: warningsForItem
        });
        continue;
      }
    }
    if (!prefix) {
      warningsForItem.push('无法从剧本定位场次，保留原名');
      items.push({
        relativePath: localPath,
        newRelativePath: localPath,
        kind: asset.kind,
        oldName: asset.label,
        newName: asset.label,
        uploadName: asset.label,
        scenes: [],
        sceneLabel: '',
        sha256: asset.digest ?? '',
        status: 'skipped',
        warnings: warningsForItem
      });
      continue;
    }
    const matched = sceneIds.map((id) => scenes[sceneOrder.get(id)!]!).filter(Boolean);
    if (asset.kind === 'scene') {
      const places = new Set(matched.map((scene) => normalizePlaceKey(scene.place)).filter(Boolean));
      if (explicit && places.size > 1) {
        warningsForItem.push('该图跨多个场景地点，旧场次前缀无法无损改成单一主场景名，保留原名');
        items.push({
          relativePath: localPath,
          newRelativePath: localPath,
          kind: asset.kind,
          oldName: asset.label,
          newName: asset.label,
          uploadName: asset.label,
          scenes: sceneIds,
          sceneLabel: prefix,
          sha256: asset.digest ?? '',
          status: 'skipped',
          warnings: warningsForItem
        });
        continue;
      }
      const place = commonValue(matched.map((scene) => scene.place));
      if (place) main = place;
      if (!state.length) {
        const time = commonValue(matched.map((scene) => scene.timeOfDay));
        if (time) state = [time];
      }
    } else if (asset.kind === 'character' && explicit) {
      // Keep the existing character name; its scope already proves the identity.
    }
    const parts = [sanitizePart(main), ...state.map(sanitizePart)].filter(Boolean);
    const flash = scope?.flashIndex !== undefined ? `（闪回${scope.flashIndex}）` : '';
    const stem = `${prefix}${flash} ${parts[0]}${parts.length > 1 ? ` · ${parts.slice(1).join(' · ')}` : ''}`.trim();
    let uploadName = stem;
    if (Array.from(stem).length > 32) {
      // Keep the exact local scope for matching; only the upload name is
      // shortened because the platform limits asset names to 32 characters.
      let shortParts = parts;
      const shortStem = () =>
        `${ALL_SCENES_MARK} ${shortParts[0]}${
          shortParts.length > 1 ? ` · ${shortParts.slice(1).join(' · ')}` : ''
        }`.trim();
      while (shortParts.length > 1 && Array.from(shortStem()).length > 32) shortParts = shortParts.slice(0, -1);
      if (Array.from(shortStem()).length <= 32) uploadName = shortStem();
      warningsForItem.push(
        Array.from(uploadName).length <= 32
          ? '本地名称超过 32 字符，上传时使用 ※ 短名；本地匹配保留完整场次'
          : '上传名称仍超过 32 字符，平台会截断；本地匹配保留完整场次'
      );
    }
    const extension = extname(localPath);
    const directory = dirname(localPath).replaceAll('\\', '/');
    const fileName = `${stem}${extension}`;
    const newRelativePath = directory && directory !== '.' ? `${directory}/${fileName}` : fileName;
    if (Array.from(fileName).length > 180) {
      warningsForItem.push('文件名超过 180 字符，已跳过');
      items.push({
        relativePath: localPath,
        newRelativePath: localPath,
        kind: asset.kind,
        oldName: asset.label,
        newName: asset.label,
        uploadName: asset.label,
        scenes: sceneIds,
        sceneLabel: prefix,
        sha256: asset.digest ?? '',
        status: 'skipped',
        warnings: warningsForItem
      });
      continue;
    }
    if (join(workspaceRoot, newRelativePath).length > 240) {
      warningsForItem.push('改名后完整路径超过 240 字符，已跳过');
      items.push({
        relativePath: localPath,
        newRelativePath: localPath,
        kind: asset.kind,
        oldName: asset.label,
        newName: asset.label,
        uploadName: asset.label,
        scenes: sceneIds,
        sceneLabel: prefix,
        sha256: asset.digest ?? '',
        status: 'skipped',
        warnings: warningsForItem
      });
      continue;
    }
    const status: AssetNamingStatus = newRelativePath === localPath ? 'unchanged' : 'rename';
    items.push({
      relativePath: localPath,
      newRelativePath,
      kind: asset.kind,
      oldName: asset.label,
      newName: stem,
      uploadName,
      scenes: sceneIds,
      sceneLabel: prefix,
      sha256: asset.digest ?? '',
      status,
      warnings: warningsForItem
    });
  }

  // Detect duplicate targets and existing foreign files before any rename.
  const oldPaths = new Set(items.map((item) => item.relativePath.toLowerCase()));
  const byTarget = new Map<string, AssetNamingItem[]>();
  for (const item of items) {
    if (item.status === 'skipped') continue;
    const key = item.newRelativePath.toLowerCase();
    const group = byTarget.get(key) ?? [];
    group.push(item);
    byTarget.set(key, group);
  }
  for (const group of byTarget.values()) {
    if (group.length > 1) {
      for (const item of group) {
        item.status = 'conflict';
        item.warnings.push('多个资产会改成同一个文件名，已跳过');
      }
    }
  }
  for (const item of items) {
    if (item.status === 'conflict' || item.status === 'skipped' || item.newRelativePath === item.relativePath) continue;
    if (oldPaths.has(item.newRelativePath.toLowerCase())) continue;
    try {
      await lstat(join(workspaceRoot, item.newRelativePath));
      item.status = 'conflict';
      item.warnings.push('目标文件名已存在且不在本次改名范围内，已跳过');
    } catch {
      /* missing target is expected */
    }
  }

  const counts = { rename: 0, unchanged: 0, skipped: 0, conflicts: 0 };
  for (const item of items) {
    if (item.status === 'rename') counts.rename++;
    else if (item.status === 'unchanged') counts.unchanged++;
    else if (item.status === 'conflict') counts.conflicts++;
    else counts.skipped++;
  }
  for (const item of items) warnings.push(...item.warnings.map((warning) => `${item.relativePath}：${warning}`));
  const digest = sha256Hex([
    scriptDigest,
    items.map((item) => [item.relativePath, item.newRelativePath, item.status, item.sha256])
  ]);
  return {
    workspaceRoot,
    scriptName,
    scriptDigest,
    digest,
    scenes,
    total: items.length,
    rename: counts.rename,
    unchanged: counts.unchanged,
    skipped: counts.skipped,
    conflicts: counts.conflicts,
    warnings: [...new Set(warnings)],
    items
  };
}

/**
 * Matching-time recovery for files already renamed by the earlier `※` run.
 * The file name stays as-is; the catalog uses the old exact scopes from the
 * latest mapping CSV so planning does not regress into ambiguous looks.
 */
export async function restoreLocalAssetLabels(workspaceRoot: string, assets: CatalogAsset[]): Promise<CatalogAsset[]> {
  const restore = await readNamingRestoreMap(workspaceRoot);
  if (!restore.size) return assets;
  return assets.map((asset) => {
    if (!asset.localPath || !asset.label.startsWith(ALL_SCENES_MARK)) return asset;
    const oldStem = restore.get(asset.localPath);
    if (!oldStem) return asset;
    return { ...asset, label: oldStem, ...parseAssetLabel(oldStem, asset.kind) };
  });
}

export interface RenameResult {
  renamed: number;
  mapping: Array<Pick<AssetNamingItem, 'relativePath' | 'newRelativePath' | 'kind' | 'sha256' | 'scenes'>>;
}

/** Two-phase rename: every source first moves to a unique temp name, then to its target. */
export async function applyAssetNamingPlan(
  workspaceRoot: string,
  report: AssetNamingReport,
  rename: (from: string, to: string) => Promise<void>
): Promise<RenameResult> {
  const pending = report.items.filter((item) => item.status === 'rename');
  const temp: Array<{ tempPath: string; item: AssetNamingItem }> = [];
  const moved: Array<{ from: string; to: string }> = [];
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    for (const [index, item] of pending.entries()) {
      const tempPath = `${item.relativePath}.jx-rename-${stamp}-${index}`;
      await rename(join(workspaceRoot, item.relativePath), join(workspaceRoot, tempPath));
      temp.push({ tempPath, item });
    }
    for (const { tempPath, item } of temp) {
      await rename(join(workspaceRoot, tempPath), join(workspaceRoot, item.newRelativePath));
      moved.push({ from: item.relativePath, to: item.newRelativePath });
    }
    return {
      renamed: moved.length,
      mapping: pending.map(({ relativePath, newRelativePath, kind, sha256, scenes }) => ({
        relativePath,
        newRelativePath,
        kind,
        sha256,
        scenes
      }))
    };
  } catch (err) {
    // Best-effort rollback, keeping the original mapping recoverable in the thrown message.
    for (const { from, to } of moved.reverse()) {
      await rename(join(workspaceRoot, to), join(workspaceRoot, from)).catch(() => undefined);
    }
    for (const { tempPath, item } of temp) {
      await rename(join(workspaceRoot, tempPath), join(workspaceRoot, item.relativePath)).catch(() => undefined);
    }
    throw err;
  }
}
