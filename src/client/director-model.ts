import type { CatalogAsset, ResolvedReference, ShotPlan } from '../shared/types.ts';
import {
  assetScopeCoversScene,
  isSamePictureCopy,
  normalizeEntityKey,
  scopeCandidates,
  timeEvidence
} from '../core/scope-label.ts';

/**
 * Reference picker rows: collapse a cloud/local duplicate picture, keeping the
 * currently bound copy when present (otherwise prefer cloud), and leave other
 * looks/costume variants visible.
 */
export function pickerOptions(options: CatalogAsset[], selectedRefKey: string, sceneId: string): CatalogAsset[] {
  const covers = (a: CatalogAsset) => assetScopeCoversScene(a.label, sceneId) === true;
  const state = (a: CatalogAsset) => normalizeEntityKey(a.state);
  // A plain cloud portrait with no look name must not hide several different
  // costume variants that all cover this scene; only collapse it with a unique look.
  const uniqueLocalLook = (cloud: CatalogAsset) =>
    new Set(
      options
        .filter(
          (o) =>
            o.source === 'local' &&
            o.kind === cloud.kind &&
            normalizeEntityKey(o.baseName) === normalizeEntityKey(cloud.baseName) &&
            covers(o) &&
            state(o)
        )
        .map(state)
    ).size === 1;
  const duplicateOf = (a: CatalogAsset, b: CatalogAsset) => {
    if (a.source === b.source || !isSamePictureCopy(a, b, sceneId)) return false;
    if (state(a) === state(b)) return true;
    const cloud = a.source === 'cloud' ? a : b;
    const local = a.source === 'local' ? a : b;
    return !state(cloud) && Boolean(state(local)) && uniqueLocalLook(cloud);
  };
  const unique: CatalogAsset[] = [];
  for (const asset of options) {
    const index = unique.findIndex((kept) => duplicateOf(kept, asset));
    if (index < 0) {
      unique.push(asset);
    } else if (asset.refKey === selectedRefKey) {
      unique[index] = asset;
    } else if (
      unique[index]!.refKey !== selectedRefKey &&
      unique[index]!.source === 'local' &&
      asset.source === 'cloud'
    ) {
      unique[index] = asset;
    }
  }
  return unique;
}

export const isBound = (ref: ResolvedReference) =>
  Boolean(ref.refKey && (ref.localPath || ref.url) && !['missing', 'ambiguous'].includes(ref.confidence));

/** Suggestions for display only. No mutation, no synthetic bindings, no lookup by row position. */
export function suggestions(shot: ShotPlan, ref: ResolvedReference, catalog: CatalogAsset[]) {
  if (ref.locked || isBound(ref) || (ref.kind !== 'character' && ref.kind !== 'scene' && ref.kind !== 'item'))
    return [];
  const sceneId = shot.scene || shot.id.split('.')[0]!;
  if (!/^\d+-\d+$/.test(sceneId)) return [];
  const flash = /[（(](?:闪回|闪切)(\d+)[）)]$/.exec(ref.slotKey);
  // A planned ordinary character slot must stay distinct from a flashback in
  // the same shot. Standalone previews without slots still infer from text.
  const regular = ref.kind === 'character' && shot.references.some((r) => r.slotKey === ref.slotKey);
  const choices = new Set(ref.choices);
  const available = catalog.filter((a) => a.kind === ref.kind && (a.localPath || a.url));
  const { scoped, ordinary } = scopeCandidates(ref.kind, ref.name, available, {
    sceneId,
    place: shot.place,
    timeOfDay: shot.timeOfDay,
    movementText: shot.source,
    flashIndex: flash ? Number(flash[1]) : regular ? null : undefined,
    allActorsInShot: shot.references.filter((r) => r.kind === 'character').map((r) => r.name)
  });
  return [
    ...scoped.map((c) => c.asset),
    ...ordinary.filter(
      (a) => choices.has(a.refKey) && (ref.kind !== 'scene' || timeEvidence(a.state, shot.timeOfDay) >= 0)
    )
  ];
}

export function omittedSlots(shot: ShotPlan) {
  const included = new Set(shot.references.map((r) => r.slotKey));
  return [
    ...new Set(
      shot.issues.flatMap((i) =>
        i.slotKey && !included.has(i.slotKey) && (i.code === 'MISSING_ASSET' || i.code === 'AMBIGUOUS_ASSET')
          ? [i.slotKey]
          : []
      )
    )
  ];
}
export function scriptLines(source: string) {
  return source
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((text) => {
      const match = /^([^△▲【：:\n]{1,40}[：:])(.+)$/.exec(text);
      return match ? { speaker: match[1]!, text: match[2]! } : { speaker: '', text };
    });
}
export function clock(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const mm = String(Math.floor(seconds / 60) % 60).padStart(2, '0');
  return `${h ? h + ':' : ''}${mm}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

export function shotStrip(shot: ShotPlan, catalog: CatalogAsset[]) {
  return shot.references.map((ref, index) => {
    const bound = isBound(ref);
    return { ref, index, bound, image: bound ? ref : suggestions(shot, ref, catalog)[0] };
  });
}
export function monitorIndex(cards: ReturnType<typeof shotStrip>) {
  // Never prefer an unassigned suggestion over confirmed pictures.
  return (
    (
      cards.find((c) => c.bound && c.ref.kind === 'scene') ??
      cards.find((c) => c.bound) ??
      cards.find((c) => c.image && c.ref.kind === 'scene') ??
      cards.find((c) => c.image)
    )?.index ?? 0
  );
}
export function takeSummary(rows: ShotPlan[], active: number, done: Set<string>) {
  const episode = rows[active]?.episode;
  if (episode == null) return [];
  return rows.flatMap(({ id, duration, episode: ep, place, issues }, index) =>
    ep !== episode
      ? []
      : [
          {
            index,
            id,
            place,
            duration,
            tone: done.has(id)
              ? 'done'
              : issues.some((i) => i.severity === 'error' && i.code !== 'WAITING_TAIL_FRAME')
                ? 'blocked'
                : issues.some((i) => i.code === 'WAITING_TAIL_FRAME')
                  ? 'wait'
                  : 'normal'
          }
        ]
  );
}
