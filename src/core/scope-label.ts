import type { AssetKind, CatalogAsset } from '../shared/types.ts';

// The browser and planner must interpret the original label, including in old
// catalogs whose baseName still contains a prefix. Never rewrite an asset ID.
// Scene lists are written as comma-separated groups and/or space-separated
// scene numbers/ranges, e.g. "1-1！6-1 7-1" or "9-1 10-1！12-1 16-1".
// Only hyphenated tokens may follow whitespace so a leading number of a name
// is never swallowed by the prefix.
const SCOPE_TOKEN = String.raw`\d+(?:-\d+)?(?:!\d+(?:-\d+)?)?`;
const SCOPE_SPACED = String.raw`\d+-\d+(?:!\d+(?:-\d+)?)?`;
const PREFIX = new RegExp(`^(${SCOPE_TOKEN}(?:[,、]${SCOPE_TOKEN}|\\s+${SCOPE_SPACED})*)\\s*`);
const FLASH = /^\(\s*(?:闪回|闪切)\s*(\d+)\s*\)\s*/;
const EXT = /\.(png|jpe?g|webp)$/i;
const CATEGORY = /^(?:角色|人物|场景|道具|物品|生物|参考)(?:图(?:片)?)?\s*\d*\s*[-_：:]\s*(?=\S)/;
const TIME = '深夜|黄昏|清晨|早晨|傍晚|凌晨|白天|日间|夜间|午后|下午|上午|正午|雪日|日|夜|晨|晚|昏';
const SEP = '[\\s·•｜|_\\-/／]';
const SCENE_TIME = new RegExp(
  `(?:${SEP}+(?:[内外]${SEP}*)?(${TIME})(?:${SEP}*[内外])?|(${TIME})${SEP}*[内外]|${SEP}+[内外])$`
);
const TIME_ONLY = new RegExp(`^(?:${TIME})$`);
/** A short prefix meaning "let the script decide every applicable scene". */
export const ALL_SCENES_MARK = '※';
const ALL_SCENES_PREFIX = /^※\s*/;

export function stripAllScenesMark(raw: string): string {
  return raw.normalize('NFKC').replace(ALL_SCENES_PREFIX, '').trim();
}

function prefixOf(raw: string) {
  const label = raw
    .normalize('NFKC')
    .trim()
    .replace(EXT, '')
    .replace(ALL_SCENES_PREFIX, '')
    .replace(CATEGORY, '')
    .replace(/\s*([!,、-])\s*/g, '$1');
  // ※ deliberately has no numeric scope: matching falls back to the
  // script-derived ordinary candidates instead of a truncated scene list.
  if (ALL_SCENES_PREFIX.test(raw.normalize('NFKC').trim())) return;
  const prefix = PREFIX.exec(label);
  // A number by itself may be part of an ordinary name (09号队员, 301室).
  if (!prefix || !/[-!,、]/.test(prefix[1]!)) return;
  let body = label.slice(prefix[0].length);
  if (!body || /^\.\d/.test(body)) return; // bare scene/shot IDs are reference names
  const flash = FLASH.exec(body);
  if (flash) body = body.slice(flash[0].length);
  return { scopes: prefix[1]!.split(/[,、\s]+/), flashIndex: flash ? Number(flash[1]) : undefined, body };
}

type Prefix = NonNullable<ReturnType<typeof prefixOf>>;

/** Numeric, closed ranges. A bare episode bound covers its first/last scene. */
function scopeRank(prefix: Prefix, sceneId: string): number | undefined {
  const scene = /^(\d+)-(\d+)(?:\.\d+)?$/.exec(sceneId);
  if (!scene) return;
  const compare = (endpoint: string, end: boolean) => {
    const [ep, part] = endpoint.split('-');
    return Number(scene[1]) - Number(ep) || Number(scene[2]) - (part == null ? (end ? Infinity : 0) : Number(part));
  };
  let ranged = false;
  for (const span of prefix.scopes) {
    const [start, end] = span.split('!');
    if (compare(start!, false) < 0 || compare(end ?? start!, true) > 0) continue;
    if (!end && start!.includes('-')) return 0;
    ranged = true;
  }
  return ranged ? 1 : undefined;
}

function flashMatches(prefix: Prefix, movementText: string, index?: number | null) {
  if (index !== undefined) return prefix.flashIndex === (index ?? undefined);
  if (prefix.flashIndex === undefined) return true;
  return [...movementText.normalize('NFKC').matchAll(/(?:闪回|闪切)\s*(\d+)/g)].some(
    (m) => Number(m[1]) === prefix.flashIndex
  );
}

export interface ParsedAssetLabel {
  baseName: string;
  state: string;
  sceneTags: string[];
}

function parseBody(body: string, kind?: AssetKind): ParsedAssetLabel {
  // The legacy suffix list is evidence, not a hard range. Do not record
  // range endpoints as exact scene tags.
  const sceneTags = [...new Set(body.match(/\b\d{1,3}-\d{1,2}(?:\.\d+)?\b/g) ?? [])];
  const name = body.replace(/(?:\s+|[·｜|•_-])(?:\d{1,3}-\d{1,2}(?:[、,，\s]+\d{1,3}-\d{1,2})*)\s*$/, '').trim();
  if (kind === 'scene') {
    const time = SCENE_TIME.exec(name);
    if (time && time.index) {
      const baseName = name
        .slice(0, time.index)
        .replace(/[\s·\-_｜|•]+$/, '')
        .trim();
      return { baseName: baseName || name, state: (time[1] ?? time[2] ?? '').replace(/间$/, ''), sceneTags };
    }
    // A look/feature suffix separated by " · " is part of the scene state
    // (破败雪日 / 暖炕 / 粮摊), not the searchable place name.
    const look = /^(.+?)\s+·\s+(.+?)(?:\s+[内外])?$/.exec(name);
    if (look) {
      return { baseName: look[1]!.trim() || name, state: look[2]!.trim(), sceneTags };
    }
    return { baseName: name, state: '', sceneTags };
  }
  const parts = name.split(/\s*[·｜|•]\s*|\s*[-_]\s*(?=[^\d])/);
  let baseName = (parts[0] ?? name).trim();
  let state = parts.slice(1).join('·').trim();
  if (kind !== 'item' && !state && /\s+/.test(baseName)) {
    const words = baseName.split(/\s+/);
    baseName = words[0]!;
    state = words.slice(1).join('·');
  }
  return { baseName, state, sceneTags };
}

export function parseAssetLabel(raw: string, kind?: AssetKind): ParsedAssetLabel {
  const prefix = kind === 'reference' ? undefined : prefixOf(raw);
  return parseBody(prefix?.body ?? stripAllScenesMark(raw).replace(EXT, '').trim(), kind);
}

export function normalizeEntityKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\s\u3000·•｜|_\-—–－/,，、。.:：;；()（）【】[\]《》<>"'“”‘’]+/g, '')
    .toLowerCase();
}

/**
 * Display copy identity used to merge the same picture imported from cloud and
 * local folders (for example "闪回2" vs "闪切2", or spacing differences).
 * Distinct scopes/looks keep a different label and stay separate candidates.
 */
export function assetLabelIdentity(label: string): string {
  return stripAllScenesMark(label)
    .normalize('NFKC')
    .replace(EXT, '')
    .replace(/闪切/g, '闪回')
    .replace(/\s+/g, '')
    .toLowerCase();
}

/** Whether a scoped asset label covers a concrete scene id; undefined means unscoped. */
export function assetScopeCoversScene(label: string, sceneId: string): boolean | undefined {
  const prefix = prefixOf(label);
  if (!prefix) return undefined;
  return scopeRank(prefix, sceneId) !== undefined;
}

/** Raw scene scope from a file label, before expanding ranges against the script. */
export function parseAssetScope(label: string): { scopes: string[]; body: string; flashIndex?: number } | undefined {
  const prefix = prefixOf(label);
  return prefix ? { scopes: prefix.scopes, body: prefix.body, flashIndex: prefix.flashIndex } : undefined;
}

/**
 * Same picture imported twice (cloud + local). Equal kind, entity and state
 * always merge; when exactly one state is empty, both labels must be scoped to
 * the current scene so a plain portrait never hides costume variants.
 */
export function isSamePictureCopy(
  a: Pick<CatalogAsset, 'kind' | 'label' | 'baseName' | 'state'>,
  b: Pick<CatalogAsset, 'kind' | 'label' | 'baseName' | 'state'>,
  sceneId?: string
): boolean {
  if (a.kind !== b.kind) return false;
  if (normalizeEntityKey(a.baseName) !== normalizeEntityKey(b.baseName)) return false;
  const sa = normalizeEntityKey(a.state);
  const sb = normalizeEntityKey(b.state);
  if (sa === sb) return true;
  if (sa && sb) return false;
  if (!sceneId) return false;
  return assetScopeCoversScene(a.label, sceneId) === true && assetScopeCoversScene(b.label, sceneId) === true;
}

const PLACE_START = new RegExp(`^(?:(?:${TIME})[内外]|[内外](?:${TIME}))`);
const PLACE_END = new RegExp(`(?:[内外](?:${TIME})|(?:${TIME})[内外]?)$`);
export function normalizePlaceKey(raw: string): string {
  return raw
    .normalize('NFKC')
    .trim()
    .replace(/^[内外]\s+|\s+[内外]$/g, '')
    .replace(/[\s\u3000/／·•｜|_\-—–－,，、。.]+/g, '')
    .replace(PLACE_START, '')
    .replace(PLACE_END, '');
}

/** Incompatible = -1, unmarked = 0, broad day/night match = 1, same time = 2. */
export function timeEvidence(state: string, expected: string): number {
  if (!state || !expected) return 0;
  const clean = (s: string) => s.replace(/[\s/／·内外]/g, '').replace(/间$/, '');
  const actual = clean(state),
    wanted = clean(expected);
  // Look names may embed a time cue (破败雪日 / 破败黄昏 / 清晨暖炕). Use it
  // before falling back to "unknown", while still ignoring unrelated words.
  const period = (s: string) =>
    /夜|晚|深夜|黄昏|凌晨/.test(s) ? 'night' : /日|晨|上午|白天|正午|午后|下午|晴|早/.test(s) ? 'day' : undefined;
  const actualPeriod = period(actual);
  const wantedPeriod = period(wanted);
  if (!actualPeriod || !wantedPeriod) return 0;
  if (actual === wanted) return 2;
  return actualPeriod === wantedPeriod ? 1 : -1;
}

export function isFlashAsset(asset: CatalogAsset): boolean {
  return prefixOf(asset.label)?.flashIndex !== undefined;
}

export function flashVariants(catalog: CatalogAsset[], sceneId: string, name: string): number[] {
  const key = normalizeEntityKey(name);
  const variants = new Set<number>();
  for (const asset of catalog) {
    if (asset.kind !== 'character') continue;
    const prefix = prefixOf(asset.label);
    if (prefix?.flashIndex === undefined || scopeRank(prefix, sceneId) === undefined) continue;
    if (normalizeEntityKey(parseBody(prefix.body, asset.kind).baseName) === key) variants.add(prefix.flashIndex);
  }
  return [...variants].sort((a, b) => a - b);
}

/** Includes unprefixed props, keeping the original catalog order and spelling. */
export function scopedItemNames(catalog: CatalogAsset[], sceneId: string, movementText: string): string[] {
  const names = new Set<string>();
  for (const asset of catalog) {
    if (asset.kind !== 'item') continue;
    const prefix = prefixOf(asset.label);
    if (prefix && (scopeRank(prefix, sceneId) === undefined || !flashMatches(prefix, movementText))) continue;
    const name = prefix ? parseBody(prefix.body, 'item').baseName : asset.baseName;
    if (name && movementText.includes(name)) names.add(name);
  }
  return [...names];
}

interface ScopeContext {
  sceneId: string;
  movementText: string;
  flashIndex?: number | null;
  timeOfDay: string;
  allActorsInShot: string[];
  place?: string;
}

export function stateEvidence(kind: AssetKind, name: string, ctx: ScopeContext): string {
  if (kind !== 'character') return ctx.movementText;
  return ctx.movementText
    .split(/[。！？；\n]/)
    .filter(
      (line) =>
        line.includes(name) &&
        !ctx.allActorsInShot.some((other) => other !== name && line.includes(other)) &&
        !/换下|脱下|脱掉/.test(line)
    )
    .join('\n');
}

/** Partition before legacy fuzzy search so a rejected scope cannot re-enter it.
 * Keep every eligible path. A local copy shadows an identically named cloud
 * candidate for automatic selection only; it is not proof of image identity. */
export function scopeCandidates(kind: AssetKind, name: string, catalog: CatalogAsset[], ctx: ScopeContext) {
  const ordinary: CatalogAsset[] = [];
  const scoped: { asset: CatalogAsset; parsed: ParsedAssetLabel; rank: number; evidence: number; shadowed: boolean }[] =
    [];
  const keyOf = kind === 'scene' ? normalizePlaceKey : normalizeEntityKey;
  const target = keyOf(name);
  const place = kind === 'scene' && ctx.place ? keyOf(ctx.place) : '';
  const evidence = stateEvidence(kind, name, ctx);
  for (const asset of catalog) {
    if (asset.kind !== kind && !(asset.kind === 'reference' && asset.source === 'local')) continue;
    const prefix = kind === 'reference' ? undefined : prefixOf(asset.label);
    if (!prefix) {
      if (typeof ctx.flashIndex !== 'number') ordinary.push(asset);
      continue;
    }
    const rank = scopeRank(prefix, ctx.sceneId);
    if (rank === undefined || !flashMatches(prefix, ctx.movementText, ctx.flashIndex)) continue;
    const parsed = parseBody(prefix.body, kind);
    const key = keyOf(parsed.baseName);
    if (!key || (key !== target && key !== place)) continue;
    const score =
      kind === 'scene'
        ? timeEvidence(parsed.state, ctx.timeOfDay)
        : Number(Boolean(parsed.state) && evidence.includes(parsed.state));
    if (score < 0) continue;
    scoped.push({
      asset,
      parsed,
      rank: rank + (prefix.flashIndex === undefined ? 2 : 0),
      evidence: score,
      shadowed: false
    });
  }
  const identity = (a: CatalogAsset) => assetLabelIdentity(a.label);
  const local = new Set(scoped.filter((c) => c.asset.source === 'local').map((c) => identity(c.asset)));
  for (const c of scoped) c.shadowed = c.asset.source === 'cloud' && local.has(identity(c.asset));
  scoped.sort((a, b) => a.rank - b.rank || b.evidence - a.evidence || Number(a.shadowed) - Number(b.shadowed));
  return { ordinary, scoped };
}
