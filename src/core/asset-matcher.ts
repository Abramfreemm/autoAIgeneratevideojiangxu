import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import type { AssetKind, CatalogAsset, MatchConfidence, ResolvedReference } from '../shared/types.ts';
import { ASSET_KIND_FOLDER_ALIASES } from '../shared/asset-kinds.ts';
import { sha256Hex } from '../shared/crypto.ts';
import { detectMediaFormat, isTrustedMediaUrl } from '../shared/media-domains.ts';

import {
  normalizeEntityKey,
  normalizePlaceKey,
  parseAssetLabel,
  scopeCandidates,
  stateEvidence,
  timeEvidence,
  type ParsedAssetLabel
} from './scope-label.ts';

export { normalizeEntityKey, normalizePlaceKey, parseAssetLabel, type ParsedAssetLabel } from './scope-label.ts';

export interface RawCloudAssetRecord {
  id?: string | number;
  task_id?: string | number;
  project_id?: string | number;
  status?: string | number;
  name?: string;
  title?: string;
  url?: string;
  image_url?: string;
  imageUrl?: string;
  result?: { url?: string };
  created_at?: string;
  updated_at?: string;
}

export function normalizeCloudAsset(
  kind: AssetKind,
  raw: RawCloudAssetRecord,
  projectId: number,
  extraAllowedHosts: readonly string[] = []
): CatalogAsset | null {
  if (raw.project_id != null && Number(raw.project_id) !== projectId) return null;
  if (raw.status != null && !/^(1|succeeded|success|completed)$/i.test(String(raw.status))) {
    return null;
  }
  const url = raw.url ?? raw.image_url ?? raw.imageUrl ?? raw.result?.url;
  if (!url || !isTrustedMediaUrl(url, extraAllowedHosts)) return null;

  const id = String(raw.id ?? raw.task_id ?? '').trim();
  const label = String(raw.name ?? raw.title ?? '').trim();
  if (!id || !label) return null;

  const parsed = parseAssetLabel(label, kind);
  const kindLabel: Record<AssetKind, string> = {
    character: '人物',
    scene: '场景',
    item: '物品',
    reference: '参考'
  };

  return {
    id,
    kind,
    source: 'cloud',
    label,
    baseName: parsed.baseName,
    state: parsed.state,
    sceneTags: parsed.sceneTags,
    url,
    refKey: `项目/${kindLabel[kind]}/${label} #${id}`,
    digest: sha256Hex([projectId, kind, id, url, raw.updated_at ?? raw.created_at ?? '']),
    projectId
  };
}

const LOCAL_FOLDERS = new Map<string, AssetKind>([
  ['生物', 'item'],
  ['生物图', 'item'],
  ['物品图片', 'item'],
  ['人物图片', 'character']
]);
for (const kind of Object.keys(ASSET_KIND_FOLDER_ALIASES) as AssetKind[]) {
  for (const alias of ASSET_KIND_FOLDER_ALIASES[kind]) LOCAL_FOLDERS.set(alias.toLowerCase(), kind);
}
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const SKIP_DIR =
  /^(?:匠序|输出|成片与尾帧|站位净图|成片|尾帧|outputs?|out|dist|build|node_modules|__MACOSX)$|\.script$/i;
const folderKind = (name: string) => LOCAL_FOLDERS.get(name.trim().toLowerCase());
const safePart = (name: string) => Boolean(name.trim()) && !/^[.]/.test(name) && !/[\\/:\0]/.test(name);

/** The display label and refKey stay verbatim; only matching metadata is inferred from folders. */
function localAssetName(stem: string, kind: AssetKind, subdirs: string[]): ParsedAssetLabel {
  const name = stem.replace(/^(?:角色|人物|场景|道具|物品|生物|参考)(?:图(?:片)?)?\s*\d*\s*[-_：:]\s*(?=\S)/, '');
  const parsed = parseAssetLabel(name, kind);
  if (kind !== 'character') return parsed;

  // Both 角色图/甲/红衣.png and 角色图/甲/红衣/正面.png describe 甲, not 红衣 or 正面.
  const folders = subdirs.filter(
    (part) => !folderKind(part) && !/^(?:妆造|造型|服装|定妆|主角|配角|群演|第\d+集|looks?)$/i.test(part)
  );
  if (!folders.length) return parsed;
  const actor = parseAssetLabel(folders[0]!, kind);
  if (!actor.baseName) return parsed;
  const look = folders.length > 1 ? parseAssetLabel(folders.at(-1)!, kind) : undefined;
  const variant = (label: ParsedAssetLabel) => {
    const suffix = label.baseName.startsWith(actor.baseName)
      ? label.baseName.slice(actor.baseName.length)
      : label.baseName;
    return [suffix, label.state]
      .filter(
        (part) =>
          part &&
          !/^(?:[（(]?\d+[）)]?|默认|正面|侧面|背面|全身|半身|定妆|主图|三视图|身份图|头像|default|portrait)$/i.test(
            part
          )
      )
      .join('·');
  };
  return {
    baseName: actor.baseName,
    state: (look && variant(look)) || variant(parsed) || actor.state,
    sceneTags: [...new Set([...actor.sceneTags, ...(look?.sceneTags ?? []), ...parsed.sceneTags])]
  };
}

export async function scanLocalAssets(workspaceRoot: string, assetDir = '资产'): Promise<CatalogAsset[]> {
  const results: CatalogAsset[] = [];
  const visited = new Set<string>();
  const buffer = Buffer.allocUnsafe(64 * 1024); // Sequential walk: one bounded buffer for the entire scan.
  const requested = assetDir.replace(/[/\\]+$/, '').split(/[/\\]/);
  if (requested.some((part) => !safePart(part) || SKIP_DIR.test(part.trim()))) return [];
  const skippable = (err: unknown) =>
    ['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES', 'EPERM', 'EBUSY'].includes((err as NodeJS.ErrnoException).code ?? '');

  async function imageDigest(path: string): Promise<string | undefined> {
    const info = await lstat(path, { bigint: true });
    if (
      !info.isFile() ||
      info.nlink !== 1n ||
      info.size < 12n ||
      info.size > MAX_IMAGE_BYTES ||
      relative(path, await realpath(path))
    )
      return;
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const current = await file.stat({ bigint: true });
      if (
        !current.isFile() ||
        current.nlink !== 1n ||
        current.dev !== info.dev ||
        current.ino !== info.ino ||
        current.size !== info.size
      )
        return;
      const size = Number(current.size);
      const hash = createHash('sha256');
      for (let offset = 0; offset < size;) {
        const length = offset === 0 ? 12 : Math.min(buffer.length, size - offset);
        const { bytesRead } = await file.read(buffer, 0, length, offset);
        if (!bytesRead) return;
        const chunk = buffer.subarray(0, bytesRead);
        if (!offset) {
          try {
            const media = detectMediaFormat(chunk);
            if (media.category !== 'image' || media.extension !== extname(path).toLowerCase().replace('.jpeg', '.jpg'))
              return;
          } catch {
            return;
          }
        }
        hash.update(chunk);
        offset += bytesRead;
      }
      const after = await file.stat({ bigint: true });
      if (
        after.nlink !== 1n ||
        after.size !== current.size ||
        after.mtimeNs !== current.mtimeNs ||
        after.ctimeNs !== current.ctimeNs
      )
        return;
      return hash.digest('hex');
    } finally {
      await file.close();
    }
  }

  async function walk(root: string, parts: string[]): Promise<void> {
    const dir = join(root, ...parts);
    const info = await lstat(dir, { bigint: true });
    if (!info.isDirectory() || info.isSymbolicLink() || relative(dir, await realpath(dir))) return;
    const id = info.ino ? `${info.dev}:${info.ino}` : dir;
    if (visited.has(id)) return;
    visited.add(id);
    const entries = await readdir(dir, { withFileTypes: true });
    // Prefer legacy paths for deterministic automatic matches; retain every path for manual bindings.
    entries.sort(
      (a, b) => Number(b.name === '资产') - Number(a.name === '资产') || a.name.localeCompare(b.name, 'zh-CN')
    );
    const category = parts.findIndex((p) => folderKind(p) !== undefined);
    const kind = category === -1 ? 'reference' : folderKind(parts[category]!)!;
    for (const entry of entries) {
      if (!safePart(entry.name) || entry.isSymbolicLink()) continue;
      try {
        if (entry.isDirectory()) {
          if (SKIP_DIR.test(entry.name.trim())) continue;
          // Never recurse across the whole project, even when a category folder is absent.
          if (
            parts.length < requested.length &&
            entry.name !== requested[parts.length] &&
            !(assetDir === '资产' && folderKind(entry.name))
          )
            continue;
          await walk(root, [...parts, entry.name]);
          continue;
        }
        if (parts.length < requested.length || !entry.isFile() || !/\.(png|jpe?g|webp)$/i.test(entry.name)) continue;
        const digest = await imageDigest(join(dir, entry.name));
        if (!digest) continue;
        const relPath = [...parts, entry.name].join('/');
        const stem = basename(entry.name, extname(entry.name));
        results.push({
          id: `local:${digest.slice(0, 16)}`,
          kind,
          source: 'local',
          label: stem,
          ...localAssetName(stem, kind, parts.slice(category + 1)),
          localPath: relPath,
          refKey: relPath,
          digest
        });
      } catch (err) {
        if (!skippable(err)) throw err;
      }
    }
  }

  try {
    if ((await lstat(workspaceRoot)).isDirectory()) await walk(await realpath(workspaceRoot), []);
  } catch (err) {
    if (!skippable(err)) throw err;
  }
  return results;
}

export interface MatchContext {
  sceneId: string;
  shotId: string;
  timeOfDay: string;
  movementText: string;
  /** Omit for movement-based inference; null = present day; number = that flashback only. */
  flashIndex?: number | null;
  allActorsInShot: string[];
  manualBindings: Record<string, string>;
  characterMemory: Map<string, CatalogAsset>;
  colors: Record<string, string>;
}

const KIND_ZH: Record<AssetKind, string> = {
  character: '人物',
  scene: '场景',
  item: '物品',
  reference: '参考'
};

export function matchAssetSlot(
  kind: AssetKind,
  entityName: string,
  catalog: CatalogAsset[],
  ctx: MatchContext
): { reference: ResolvedReference; issue?: { code: 'MISSING_ASSET' | 'AMBIGUOUS_ASSET'; message: string } } {
  const flash = kind === 'character' && typeof ctx.flashIndex === 'number' ? `（闪回${ctx.flashIndex}）` : '';
  const slotKey = `${KIND_ZH[kind]}·${entityName}${flash}`;
  const { ordinary, scoped } = scopeCandidates(kind, entityName, catalog, ctx);
  const keyOf = kind === 'scene' ? normalizePlaceKey : normalizeEntityKey;
  const target = keyOf(entityName);
  let candidates = ordinary.filter((a) => a.baseName === entityName || (target && keyOf(a.baseName) === target));

  // Fuzzy lookups are legacy-only. Never expand a scope to a similar name.
  if (!scoped.length && !candidates.length && target.length >= 2) {
    candidates = ordinary.filter((a) => {
      const key = keyOf(a.baseName);
      if (kind === 'scene') return a.kind === 'scene' && !!key && (key.includes(target) || target.includes(key));
      return key.length >= 2 && (key.startsWith(target) || target.startsWith(key));
    });
  }
  const allChoices = [...scoped.map((c) => c.asset.refKey), ...candidates.map((a) => a.refKey)];
  if (kind === 'scene' && ctx.timeOfDay)
    candidates = candidates.filter((a) => timeEvidence(a.state, ctx.timeOfDay) >= 0);
  const cloudCandidates = candidates.filter((a) => a.source === 'cloud');
  let workingPool = cloudCandidates.length ? cloudCandidates : candidates;
  const best = scoped[0];
  if (best) {
    let tier = scoped.filter((c) => !c.shadowed && c.rank === best.rank && c.evidence === best.evidence);
    const cloudTier = tier.filter((c) => c.asset.source === 'cloud');
    const localTier = tier.filter((c) => c.asset.source === 'local');
    // The same picture is commonly present both in the Lingju project library and
    // in the local 资产 folder. If both copies describe the same look (one state is
    // empty or both match), use the uploaded cloud copy instead of blocking as
    // ambiguous or making the user pick between two identical images.
    if (cloudTier.length && localTier.length) {
      const stateOf = (c: (typeof tier)[number]) => normalizeEntityKey(c.parsed.state || c.asset.state);
      const cloudStates = new Set(cloudTier.map(stateOf));
      const localStates = new Set(localTier.map(stateOf));
      const compatible =
        [...cloudStates].some((s) => !s || localStates.has(s)) ||
        [...localStates].some((s) => !s || cloudStates.has(s));
      if (compatible) tier = cloudTier;
    }
    workingPool = tier.map((c) => c.asset);
  }

  const manualRefKey = ctx.manualBindings[slotKey];
  let hit = manualRefKey ? catalog.find((a) => a.refKey === manualRefKey) : undefined;
  let confidence: MatchConfidence = hit ? 'manual' : 'missing';
  // A vanished manual choice needs review, not a silent automatic replacement.
  if (manualRefKey && !hit) workingPool = [];

  // Count images, not copies. Filter for evidence first: aliases may have different scene tags or looks.
  const imageCount = (pool: CatalogAsset[]) => {
    if (pool.length < 2) return pool.length;
    const seen = new Set<string>();
    for (const a of pool) seen.add(a.digest ? `${a.kind}:${a.digest}` : `path:${a.refKey}`);
    return seen.size;
  };

  if (!hit && best) {
    // An unresolved scoped tie must not fall through to memory or a plain portrait.
    if (imageCount(workingPool) === 1) {
      hit = workingPool[0];
      confidence = best.evidence ? 'exact' : 'normalized';
    }
  } else if (!hit && workingPool.length > 0) {
    // 1. Direct scene-tag binding (e.g. "塞西莉亚 16-2、17-1" matches scene "16-2")
    const sceneTagged = workingPool.filter(
      (a) => a.sceneTags.includes(ctx.sceneId) || a.sceneTags.includes(ctx.shotId)
    );
    if (imageCount(sceneTagged) === 1) {
      hit = sceneTagged[0];
      confidence = 'normalized';
    } else if (sceneTagged.length > 1) {
      workingPool = sceneTagged;
    }
  }

  if (!hit && !best && workingPool.length > 0) {
    // 2. State / time-of-day evidence match
    const evidence = stateEvidence(kind, entityName, ctx);
    const stateMatches = workingPool.filter(
      (a) => a.state && (kind === 'scene' ? timeEvidence(a.state, ctx.timeOfDay) > 0 : evidence.includes(a.state))
    );

    if (imageCount(stateMatches) === 1) {
      hit = stateMatches[0];
      confidence = 'exact';
    } else if (stateMatches.length === 0) {
      if (kind === 'character' && /换上|换了|换下|换装|脱下|穿上|闪回|次日/.test(ctx.movementText)) {
        ctx.characterMemory.delete(slotKey);
      }

      if (imageCount(workingPool) === 1) {
        hit = workingPool[0];
        confidence = hit!.sceneTags.length > 0 ? 'normalized' : 'exact';
      } else {
        // Prefer stateless base portrait if no scene/costume evidence matched
        const plainBase = workingPool.filter((a) => !a.state && a.sceneTags.length === 0);
        if (imageCount(plainBase) === 1) {
          hit = plainBase[0];
          confidence = 'normalized';
        } else {
          const prior = ctx.characterMemory.get(slotKey);
          hit = prior && workingPool.find((a) => a.refKey === prior.refKey && a.digest === prior.digest);
          confidence = hit ? 'memory' : 'ambiguous';
        }
      }
    } else {
      confidence = 'ambiguous';
    }
  }

  // Scoped and out-of-slot manual selections are not continuity evidence.
  if (hit && kind === 'character' && !flash) {
    if (candidates.includes(hit)) ctx.characterMemory.set(slotKey, hit);
    else ctx.characterMemory.delete(slotKey);
  }
  const state = hit && (scoped.find((c) => c.asset === hit)?.parsed.state ?? hit.state);

  const reference: ResolvedReference = {
    slotKey,
    kind,
    name: entityName,
    label: hit?.label ?? slotKey,
    state: state || undefined,
    source: hit?.source ?? 'local',
    refKey: hit?.refKey ?? '',
    assetId: hit?.id,
    url: hit?.url,
    localPath: hit?.localPath,
    digest: hit?.digest,
    color: ctx.colors[entityName],
    confidence: hit ? confidence : workingPool.length > 0 ? 'ambiguous' : 'missing',
    choices: allChoices,
    locked: false
  };

  if (!hit) {
    return {
      reference,
      issue:
        workingPool.length > 0
          ? {
              code: 'AMBIGUOUS_ASSET',
              message: `${slotKey} 存在 ${imageCount(workingPool)} 张候选图：请在参考图下拉框选定一张（默认仅当前段，可选应用范围）`
            }
          : {
              code: 'MISSING_ASSET',
              message: `${slotKey} 缺图或时段不符：请在网端补传对应资产，或在参考图下拉框手动绑定；也可勾选“缺图/歧义镜头继续生成”`
            }
    };
  }

  return { reference };
}
