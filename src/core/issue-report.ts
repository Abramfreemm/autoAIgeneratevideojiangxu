import type { ProjectPlan, ShotIssue, ShotPlan } from '../shared/types.ts';

export const ISSUE_ACTION_HINTS: Record<string, string> = {
  MISSING_ASSET:
    '在镜头参考图下拉框手动绑定对应资产（默认为当前段，可按场次、本集或全表指定范围）；或在网端补传该角色/场景资产；若暂不需要该参考图，可勾选“缺图/歧义镜头跳过缺失参考图继续生成”后重新编排。',
  AMBIGUOUS_ASSET:
    '在镜头参考图下拉框选定一张候选图（默认为当前段，可按场次、本集或全表指定范围）；或勾选“缺图/歧义镜头跳过缺失参考图继续生成”后重新编排。',
  WAITING_TAIL_FRAME: '先生成同场前一段，执行“核对任务”后点“提取续接尾帧并上传”，核对处理结果。',
  EDIT_NEEDS_REVIEW: '展开“编辑分镜”，比对保留的手工稿与新图序及站位；确认或修改正文并保存后再核价。',
  TAIL_FRAME_MODIFIED: '尾帧文件已被修改，请重新执行“核对任务”并重新提取尾帧。',
  NO_COMPATIBLE_MODEL:
    '检查所选模型、时长、分辨率、画幅是否匹配当前模型能力；若镜头没有参考图，请至少绑定一张参考图或改用支持零参考图的模型。',
  BLOCKING_REVIEW_REQUIRED: '查看“读本复核”或工程内“校订.json”，修正该段站位/人物后重新编排。',
  BEAT_TOO_LONG: '缩短单句台词/动作，或提高“单段上限”后重新编排。',
  RHYTHM_TOO_SLOW: '更换支持更短时长（≤6 秒）的模型，或接受该模型的最短时长。',
  PROMPT_TOO_LONG: '缩短分镜正文或调整模板/精简参考图后重新编排。',
  EXTRA_ASSET_INVALID: '重新选择该镜头的补充参考图。',
  DUPLICATE_ASSET: '更换重复的参考图，避免同一段重复使用同一素材。'
};

export interface IssueReportResult {
  generatedAt: string;
  markdown: string;
  data: {
    generatedAt: string;
    workspaceRoot: string;
    scriptName: string;
    revision: string;
    episodeSelection?: number[];
    availableEpisodes?: number[];
    summary: {
      totalShots: number;
      blockingShots: number;
      warningShots: number;
      issueCounts: Record<string, number>;
    };
    shots: Array<{
      id: string;
      episode: number;
      scene: string;
      duration: number;
      issues: Array<{ code: string; severity: string; message: string; slotKey?: string }>;
      references: Array<{
        slotKey: string;
        name: string;
        label: string;
        confidence: string;
        refKey: string;
        choices: number;
      }>;
      source: string;
      suggestions: string[];
    }>;
  };
}

function uniqueSuggestions(issues: ShotIssue[]): string[] {
  const out: string[] = [];
  for (const issue of issues) {
    const hint = ISSUE_ACTION_HINTS[issue.code];
    if (hint && !out.includes(hint)) out.push(hint);
  }
  if (out.length === 0) out.push('请按问题描述检查该镜头参考图、原文与模型设置后重新编排。');
  return out;
}

export function buildIssueReport(plan: ProjectPlan, workspaceRoot: string): IssueReportResult {
  const generatedAt = new Date().toISOString();
  const issueCounts: Record<string, number> = {};
  const problematic: ShotPlan[] = [];
  let blockingShots = 0;
  let warningShots = 0;

  for (const shot of plan.shots) {
    if (shot.issues.length === 0) continue;
    problematic.push(shot);
    const hasError = shot.issues.some((i) => i.severity === 'error');
    if (hasError) blockingShots++;
    else warningShots++;
    for (const issue of shot.issues) {
      issueCounts[issue.code] = (issueCounts[issue.code] ?? 0) + 1;
    }
  }

  const data: IssueReportResult['data'] = {
    generatedAt,
    workspaceRoot,
    scriptName: plan.scriptName,
    revision: plan.revision,
    episodeSelection: plan.episodeSelection,
    availableEpisodes: plan.availableEpisodes,
    summary: {
      totalShots: plan.shots.length,
      blockingShots,
      warningShots,
      issueCounts
    },
    shots: problematic.map((shot) => ({
      id: shot.id,
      episode: shot.episode,
      scene: shot.scene,
      duration: shot.duration,
      issues: shot.issues.map((i) => ({
        code: i.code,
        severity: i.severity,
        message: i.message,
        slotKey: i.slotKey
      })),
      references: shot.references.map((r) => ({
        slotKey: r.slotKey,
        name: r.name,
        label: r.label,
        confidence: r.confidence,
        refKey: r.refKey,
        choices: r.choices.length
      })),
      source: shot.source,
      suggestions: uniqueSuggestions(shot.issues)
    }))
  };

  const lines: string[] = [
    '# 匠序 · 问题镜头清单',
    '',
    `- 生成时间：${generatedAt}`,
    `- 工程目录：${workspaceRoot}`,
    `- 剧本：${plan.scriptName}`,
    `- 计划修订：${plan.revision}`,
    `- 生成集数：${plan.episodeSelection?.length ? plan.episodeSelection.join(',') : '全部集数'}`,
    `- 镜头总数：${plan.shots.length}；有问题镜头：${problematic.length}（阻塞 ${blockingShots}，警告 ${warningShots}）`,
    '',
    '## 问题汇总'
  ];

  if (Object.keys(issueCounts).length === 0) {
    lines.push('', '当前没有有问题的镜头。');
  } else {
    lines.push('', '| 问题代码 | 次数 | 修改建议 |', '| --- | ---: | --- |');
    for (const [code, count] of Object.entries(issueCounts).sort((a, b) => b[1] - a[1])) {
      const hint = ISSUE_ACTION_HINTS[code] ?? '按问题描述修正后重新编排。';
      lines.push(`| ${code} | ${count} | ${hint.replace(/\|/g, '/')} |`);
    }
  }

  lines.push('', '## 逐镜头问题记录');
  if (problematic.length === 0) {
    lines.push('', '无。');
  }

  for (const shot of problematic) {
    const hasError = shot.issues.some((i) => i.severity === 'error');
    lines.push(
      '',
      `### ${shot.id}（第 ${shot.episode} 集 · ${shot.scene} · ${shot.duration}s · ${hasError ? '阻塞' : '警告'}）`,
      '',
      '**问题：**'
    );
    for (const issue of shot.issues) {
      lines.push(`- [${issue.severity === 'error' ? '阻塞' : '警告'}] ${issue.code}：${issue.message}`);
    }
    lines.push('', '**参考图状态：**');
    if (shot.references.length === 0) {
      lines.push('- 无参考图');
    } else {
      for (const ref of shot.references) {
        const state = ref.refKey ? `已绑定：${ref.label}` : '未绑定';
        lines.push(
          `- ${ref.slotKey} → ${state}（${ref.confidence}${ref.choices.length ? `，候选 ${ref.choices.length} 张` : ''}）`
        );
      }
    }
    const excerpt = shot.source.length > 600 ? shot.source.slice(0, 600) + '…' : shot.source;
    lines.push('', '**原稿片段：**', '', '```text', excerpt, '```');
    lines.push('', '**修改建议：**');
    for (const suggestion of uniqueSuggestions(shot.issues)) {
      lines.push(`- ${suggestion}`);
    }
  }

  return { generatedAt, markdown: lines.join('\n') + '\n', data };
}
