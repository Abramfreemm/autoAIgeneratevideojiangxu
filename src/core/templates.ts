import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PromptTemplate } from '../shared/types.ts';
import { JiangxuError } from '../shared/errors.ts';
import { CN_TEMPLATE_VERSION, RHYTHM_PROMPT_RULES } from './rhythm.ts';

const NEW_SHOT_PROMPT_BODY = `短剧分镜，9:16竖屏。
${RHYTHM_PROMPT_RULES}
自然切镜，禁止同一人物同景别连续切（不论机位；两人正反打交替、换人物或换景别才可切），保持轴线不越轴不跳轴；不做焦点拉动与大运镜；人物说话以近景开始、近景结束，中间穿插现场人物情绪反应（反应镜头用对方中近景，或过肩反应中被摄对象取中近景，与说话近景区分景别；反应者仅限剧情在场角色，不得出现路人），长台词切反应；过肩镜头用于带关系交代（双人中景）、紧凑双人调度与反应穿插（被摄对象取中近景），主对话主体用正反打近景；若说话恰在段落末尾，说话近景收完后再补中全景落幅镜；疑问句感叹句用说话者单人近景，对方反应接正反打。角色反应连接顺畅：先对位再微晃，人物站位固定标记，相邻镜头站位、朝向、面朝方向与道具位置严格承接；反应镜头简短，不做长时间静止或等待。
专注人物情绪表达与表演：情绪浓度给足（表达方式按角色内敛/外放，压抑亦是浓度），视线精准，微妙面部紧张，逼真眨眼，自然呼吸和胸部运动，湿润的活眼睛带真实环境捕捉光（眼神光来自环境窗光/实景光源，不额外打灯），禁止眼睛异常自发光；沉默角色通过不规则眨眼、细微眼动、微表情、自然呼吸、上半身与头部姿势微微变化（脚下站位不动）、真实倾听行为保持生命感；说话气息语速自然连贯，允许停顿吞字与尾音变化，禁播音腔机器朗读。演员禁止直视镜头（单人近景与正反打对镜中视线与镜头轴线夹角≥15°；过肩镜头中看向对戏演员方向即合规），拒绝主观镜头；角色OS不张嘴。
画面：写实主义、真实比例、SSS+哑光肤质、真实毛孔瑕疵、好莱坞胶片质感（细颗粒、柔反差，属真实摄影成像特征，非滤镜式风格化），4K电影质感；自然光，柔和明暗层次，无舞台顶光、无突兀光束；色调统一，色板与资产清单严格一致，画面纯净无脏污（纯净指无脏污杂物，非无皮肤纹理）。禁止：字幕/歌词/字幕卡及凭空出现的大字（环境固有标识除外）、多余人物、多个相同人物/双胞胎、人物站位穿帮、人物面部穿帮、多手指、建模穿帮、CG/3D/UE5/卡通/塑料感/磨皮美颜、色彩偏移/色温突变/饱和度跳变/风格化渲染。
声音：仅人物对白（真人电影表演）+ 环境自然音效；无BGM、无任何非音效音乐。
严格限制：剧本中带 OS、VO、画外音、心声 的台词只允许作为画外音/内心声出现，角色嘴部必须闭合、不得有说话口型或口型动作，画面只表现动作、环境或他人反应。`;

const NEW_CN_SHOT_PROMPT_BODY = `红果女频短剧分镜，9:16竖屏。
单镜头最长不超过3秒；自然切镜，禁止同一人物同景别连续切（不论机位；两人正反打交替、换人物或换景别才可切），保持轴线不越轴不跳轴；不做焦点拉动与大运镜；人物说话以近景开始、近景结束，中间穿插现场人物情绪反应（反应镜头用对方中近景，或过肩反应中被摄对象取中近景，与说话近景区分景别；反应者仅限剧情在场角色，不得出现路人），长台词切反应；过肩镜头用于带关系交代（双人中景）、紧凑双人调度与反应穿插（被摄对象取中近景），主对话主体用正反打近景；若说话恰在段落末尾，说话近景收完后再补中全景落幅镜；疑问句感叹句用说话者单人近景，对方反应接正反打。角色反应连接顺畅：人物站位固定标记，相邻镜头站位、朝向、面朝方向与道具位置严格承接；反应戏保留反应前微暂停，不因时长截断情绪节奏。
专注人物情绪表达与表演：情绪浓度给足（表达方式按角色内敛/外放，压抑亦是浓度），视线精准，微妙面部紧张，逼真眨眼，自然呼吸和胸部运动，湿润的活眼睛带真实环境捕捉光（眼神光来自环境窗光/实景光源，不额外打灯），禁止眼睛异常自发光；沉默角色通过不规则眨眼、细微眼动、微表情、自然呼吸、上半身与头部姿势微微变化（脚下站位不动）、真实倾听行为保持生命感；说话气息语速自然连贯，允许停顿吞字与尾音变化，禁播音腔机器朗读。演员禁止直视镜头（单人近景与正反打对镜中视线与镜头轴线夹角≥15°；过肩镜头中看向对戏演员方向即合规），拒绝主观镜头；角色OS不张嘴。
画面：写实主义、真实比例、SSS+哑光肤质、真实毛孔瑕疵、好莱坞胶片质感（细颗粒、柔反差，属真实摄影成像特征，非滤镜式风格化），4K电影质感；自然光，柔和明暗层次，无舞台顶光、无突兀光束；色调统一，色板与资产清单严格一致，画面纯净无脏污（纯净指无脏污杂物，非无皮肤纹理）。禁止：字幕/歌词/字幕卡及凭空出现的大字（环境固有标识除外）、多余人物、多个相同人物/双胞胎、人物站位穿帮、人物面部穿帮、多手指、建模穿帮、CG/3D/UE5/卡通/塑料感/磨皮美颜、色彩偏移/色温突变/饱和度跳变/风格化渲染。
声音：仅人物对白（真人电影表演，自然停顿呼吸吞字、情绪压抑与潜台词）+ 环境自然音效；无BGM、无任何非音效音乐。`;

const DEFAULT_FALLBACK_TEMPLATES: PromptTemplate[] = [
  {
    id: 'realistic-cn-vertical',
    name: 'AI国内仿真人（写实竖屏 9:16）',
    version: CN_TEMPLATE_VERSION,
    aspectRatio: '9:16',
    description:
      '面向国内写实真人短剧：中文对白、国内实景与东亚真人面孔，使用统一的新版短剧分镜/表演/画面/声音提示词前缀。',
    dialogueLanguage: 'zh',
    referenceSyntax: 'default',
    promptLayout: 'standard',
    body: NEW_CN_SHOT_PROMPT_BODY
  },
  {
    id: 'realistic-overseas-vertical',
    name: 'AI海外仿真人（写实竖屏 9:16）',
    version: 3,
    aspectRatio: '9:16',
    description:
      '面向海外写实真人短剧：仅使用英文台词并自动附中文语气括号描述、@图N 参考图说明、海外人物与实景，使用统一的新版短剧分镜/表演/画面/声音提示词前缀。',
    dialogueLanguage: 'en',
    referenceSyntax: '@图',
    promptLayout: 'standard',
    body: NEW_SHOT_PROMPT_BODY
  }
];

function resolveTemplatesPath(): string | null {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(here, 'templates/prompts.json'),
    resolve(here, '../templates/prompts.json'),
    resolve(here, '../../templates/prompts.json')
  ];
  return candidates.find((p) => existsSync(p)) ?? null;
}

export class PromptTemplateRegistry {
  private readonly templates = new Map<string, PromptTemplate>();

  constructor(initial: PromptTemplate[] = DEFAULT_FALLBACK_TEMPLATES) {
    for (const tpl of initial) {
      this.templates.set(tpl.id, tpl);
    }
  }

  static async loadDefault(customTemplates: PromptTemplate[] = []): Promise<PromptTemplateRegistry> {
    const filePath = resolveTemplatesPath();
    let loaded: PromptTemplate[] = DEFAULT_FALLBACK_TEMPLATES;
    if (filePath) {
      const raw = await readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as PromptTemplate[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        loaded = parsed;
      }
    }
    return new PromptTemplateRegistry([...loaded, ...customTemplates]);
  }

  list(): PromptTemplate[] {
    return [...this.templates.values()];
  }

  get(id: string): PromptTemplate {
    const hit = this.templates.get(id);
    if (!hit) {
      throw new JiangxuError('INVALID_INPUT', `未找到提示词模板：${id}`);
    }
    return hit;
  }

  getOrDefault(id?: string): PromptTemplate {
    if (id && this.templates.has(id)) return this.templates.get(id)!;
    return this.list()[0]!;
  }

  register(template: PromptTemplate): void {
    if (!template.id.trim() || !template.body.trim()) {
      throw new JiangxuError('INVALID_INPUT', '模板 id 与 body 不能为空');
    }
    this.templates.set(template.id, { ...template, body: template.body.trim() });
  }
}
