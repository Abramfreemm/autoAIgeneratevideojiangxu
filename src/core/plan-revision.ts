import { sha256Hex } from '../shared/crypto.ts';
import type { PlanOptions, ProjectPlan } from '../shared/types.ts';

// Do not include timestamps or transient service messages. A catalog-only change must still invalidate proposals.
export function planRevision(
  plan: Pick<
    ProjectPlan,
    | 'workspaceRoot'
    | 'ownerScope'
    | 'selectedProject'
    | 'scriptName'
    | 'sourceDigest'
    | 'planKey'
    | 'templateVersion'
    | 'shots'
    | 'assetsCatalog'
    | 'colors'
  >,
  options: Partial<PlanOptions>
) {
  return sha256Hex([
    'jx-plan-2',
    plan.workspaceRoot,
    plan.ownerScope,
    plan.selectedProject?.id,
    plan.scriptName,
    plan.sourceDigest,
    plan.planKey,
    plan.templateVersion,
    plan.shots,
    plan.assetsCatalog,
    plan.colors,
    options
  ]).slice(0, 24);
}
