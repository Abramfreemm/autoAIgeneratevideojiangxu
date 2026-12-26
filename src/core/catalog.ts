import type { AssetKind, CatalogAsset, ShotIssue, ShotPlan } from '../shared/types.ts';

export interface CatalogEntry {
  asset: CatalogAsset;
  /** Indices in the original plan, not in the current search results. */
  shotIndices: number[];
  searchText: string;
}

export interface CatalogProblem {
  shotIndex: number;
  code: Extract<ShotIssue['code'], 'MISSING_ASSET' | 'AMBIGUOUS_ASSET' | 'DUPLICATE_ASSET' | 'EXTRA_ASSET_INVALID'>;
  slotKey?: string;
  warning: boolean;
  /** An invalid extra is still removable even if the asset vanished from the catalog. */
  extraKey?: string;
}

export interface CatalogFilter {
  query?: string;
  kind?: AssetKind | 'all';
  source?: CatalogAsset['source'] | 'all';
  usage?: 'all' | 'used' | 'unused' | 'current';
}

const normalizeSearch = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('\\', '/');

/** A browser-safe index of explicit bindings. Candidate choices and generated plates/tails are not uses. */
export function buildCatalog(plan: {
  assetsCatalog: readonly CatalogAsset[];
  shots: readonly Pick<ShotPlan, 'references' | 'issues'>[];
}) {
  const byKey = new Map<string, CatalogEntry>();
  const missing: CatalogProblem[] = [];
  const conflicts: CatalogProblem[] = [];
  for (const asset of plan.assetsCatalog) {
    if (!asset.refKey || byKey.has(asset.refKey)) continue;
    const text = [
      asset.label,
      asset.baseName,
      asset.state,
      ...asset.sceneTags,
      asset.id,
      asset.refKey,
      asset.localPath
    ];
    byKey.set(asset.refKey, { asset, shotIndices: [], searchText: normalizeSearch(text.join(' ')) });
  }

  plan.shots.forEach((shot, shotIndex) => {
    // Tolerant plans omit unresolved references, but keep their issues as warnings.
    const slots = new Map<string, CatalogProblem>();
    let hasInvalidExtra = false;
    for (const ref of shot.references) {
      if (ref.kind === 'blocking_plate' || ref.kind === 'tail_frame') continue;
      if (ref.confidence === 'missing' || ref.confidence === 'ambiguous') {
        if (ref.extra) {
          hasInvalidExtra = true;
          missing.push({
            shotIndex,
            code: 'EXTRA_ASSET_INVALID',
            slotKey: ref.slotKey,
            warning: false,
            extraKey: ref.refKey
          });
        } else {
          const code = ref.confidence === 'missing' ? 'MISSING_ASSET' : 'AMBIGUOUS_ASSET';
          slots.set(ref.slotKey, { shotIndex, code, slotKey: ref.slotKey, warning: false });
        }
        continue;
      }
      const indices = byKey.get(ref.refKey)?.shotIndices;
      if (indices && indices.at(-1) !== shotIndex) indices.push(shotIndex);
    }
    for (const issue of shot.issues) {
      const { code, slotKey } = issue;
      const warning = issue.severity === 'warning';
      if (code === 'MISSING_ASSET' || code === 'AMBIGUOUS_ASSET') {
        slots.set(slotKey ?? code, { shotIndex, code, slotKey, warning });
      } else if (code === 'DUPLICATE_ASSET') {
        conflicts.push({ shotIndex, code, slotKey, warning });
      } else if (
        code === 'EXTRA_ASSET_INVALID' &&
        !hasInvalidExtra &&
        !shot.references.some((ref) => ref.kind === 'blocking_plate' && ref.confidence === 'missing')
      ) {
        missing.push({ shotIndex, code, slotKey, warning });
      }
    }
    for (const problem of slots.values()) {
      (problem.code === 'MISSING_ASSET' ? missing : conflicts).push(problem);
    }
  });
  const entries = [...byKey.values()];
  const used = entries.reduce((n, entry) => n + Number(entry.shotIndices.length > 0), 0);
  return { entries, used, missing, conflicts };
}

export function filterCatalog(
  entries: readonly CatalogEntry[],
  filter: CatalogFilter,
  currentIndex = -1
): CatalogEntry[] {
  const terms = normalizeSearch(filter.query ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return entries.filter(({ asset, shotIndices, searchText }) => {
    if (filter.kind && filter.kind !== 'all' && asset.kind !== filter.kind) return false;
    if (filter.source && filter.source !== 'all' && asset.source !== filter.source) return false;
    if (filter.usage === 'current' && !shotIndices.includes(currentIndex)) return false;
    if (filter.usage === 'used' && !shotIndices.length) return false;
    if (filter.usage === 'unused' && shotIndices.length) return false;
    return terms.every((term) => searchText.includes(term));
  });
}

/** Mirror planner duplicate detection, but only remove the exact path stored in options.extras. */
export function extraAction(asset: CatalogAsset, shot?: Pick<ShotPlan, 'references'>) {
  if (!shot) return 'no-shot';
  if (shot.references.some((r) => r.extra && r.refKey === asset.refKey)) return 'remove';
  const media = asset.url || asset.digest || asset.localPath;
  if (shot.references.some((r) => r.refKey === asset.refKey || (media && media === (r.url || r.digest || r.localPath))))
    return 'in-use';
  return 'add';
}

export function catalogPage<T>(items: readonly T[], requestedPage: number, size = 8) {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.max(0, Math.min(requestedPage, pages - 1));
  return { page, pages, rows: items.slice(page * size, (page + 1) * size) };
}
