import { sha256Hex } from '../shared/crypto.ts';
import { planRevision } from './plan-revision.ts';
import { assertCondition } from '../shared/errors.ts';
import type { PlanOptions, ProjectPlan, ShotPlan } from '../shared/types.ts';

export interface DirectionEdit {
  id: string;
  direction: string;
  prefix?: string;
  source?: string;
}

/** Every dialogue line must survive in order, including repeats, voice markers and translated speech. */
function checkDialogue(shot: ShotPlan, direction: string) {
  let cursor = 0;
  for (const line of shot.source.split(/\r?\n/).map((line) => line.trim())) {
    if (!/^(?:△(?=\S))?[^△▲【[：:]{1,60}[：:]\s*\S/.test(line)) continue;
    const index = direction.indexOf(line, cursor);
    assertCondition(index >= 0, 'INVALID_INPUT', `${shot.id} 请按原顺序逐字保留说话人和对白：${line.slice(0, 100)}`);
    cursor = index + line.length;
  }
}

/** Validate the entire batch before publishing a single new snapshot (no partial AI edits). */
export function applyDirectionEdits(plan: ProjectPlan, options: PlanOptions, rows: DirectionEdit[], ai: boolean) {
  assertCondition(Array.isArray(rows) && rows.length > 0 && rows.length <= 10, 'INVALID_INPUT', '一次写入 1 至 10 段');
  const changes = new Map<string, DirectionEdit>();
  const edits = { ...options.edits };
  for (const row of rows) {
    const shot = plan.shots.find((s) => s.id === row?.id);
    assertCondition(shot && !changes.has(shot.id), 'INVALID_INPUT', `镜头不存在或重复：${row?.id}`);
    assertCondition(
      typeof row.direction === 'string' && row.direction.trim().length > 0 && row.direction.length <= 12000,
      'INVALID_INPUT',
      '分镜正文长度需在 1–12000 字之间'
    );
    assertCondition(!/@图(?:片)?\s*\d+/.test(row.direction), 'INVALID_INPUT', '不要在正文中重复编写参考图编号');
    if (ai) checkDialogue(shot, row.direction);
    const prefix = ai ? shot.prefix : (row.prefix ?? shot.prefix);
    const source = ai ? shot.source : (row.source ?? shot.source);
    assertCondition(
      typeof prefix === 'string' && prefix.trim().length > 0 && prefix.length <= 20000,
      'INVALID_INPUT',
      '提示词前缀长度需在 1–20000 字之间'
    );
    assertCondition(
      typeof source === 'string' && source.trim().length > 0 && source.length <= 12000,
      'INVALID_INPUT',
      '原文长度需在 1–12000 字之间'
    );
    edits[shot.id] = { baseDigest: shot.baseDigest, direction: row.direction, prefix, source };
    changes.set(shot.id, row);
  }
  const shots: ShotPlan[] = [];
  for (const original of plan.shots) {
    const edit = changes.has(original.id) ? edits[original.id] : undefined;
    let s = original;
    if (edit) {
      const prompt = `${edit.prefix}\n${edit.direction}`;
      const lineage = sha256Hex([
        plan.ownerScope,
        s.scene,
        s.id,
        prompt,
        s.references.map((r) => [r.refKey, r.digest]),
        s.modelCode,
        s.duration,
        s.modelParams
      ]);
      s = {
        ...s,
        source: edit.source!,
        direction: edit.direction,
        prefix: edit.prefix!,
        prompt,
        lineage,
        issues: s.issues.filter((i) => i.code !== 'EDIT_NEEDS_REVIEW' && i.code !== 'PROMPT_TOO_LONG')
      };
    }
    const prev = shots.at(-1);
    if (plan.mode === 'workbench' && prev && prev.id === s.previousShotId && prev.lineage !== s.previousLineage) {
      // Keep the numbered tail slot (and the prompt guide), never an obsolete image.
      const references = s.references.map((r) =>
        r.kind !== 'tail_frame'
          ? r
          : {
              ...r,
              url: undefined,
              localPath: undefined,
              digest: undefined,
              assetId: undefined,
              refKey: '',
              sourceTaskId: undefined,
              confidence: 'missing' as const
            }
      );
      const issues = s.issues.filter((i) => !['TAIL_FRAME_MODIFIED', 'WAITING_TAIL_FRAME'].includes(i.code));
      issues.push({
        code: 'WAITING_TAIL_FRAME',
        severity: 'error',
        message: `前段 ${prev.id} 已更改，需重新核对并提取尾帧`
      });
      s = {
        ...s,
        previousLineage: prev.lineage,
        lineage: sha256Hex([s.lineage, prev.lineage, 'waiting']),
        references,
        issues
      };
    }
    shots.push(s);
  }
  const next = { ...options, edits };
  return { options: next, plan: { ...plan, revision: planRevision({ ...plan, shots }, next), shots } };
}
