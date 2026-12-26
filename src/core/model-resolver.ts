import type { ModelFormField, ModelFormOption, ModelReferenceSpec, VideoModelSpec } from '../shared/types.ts';
import { JiangxuError } from '../shared/errors.ts';

const DURATION_FIELD_NAMES = new Set([
  'duration',
  'video_duration',
  'duration_seconds',
  'duration_second',
  'video_length',
  'video_time',
  'time'
]);
const DURATION_RE = /(?:^|_)(?:duration|length|time)(?:$|_)|时长|秒数|视频长度/i;

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeOption(raw: unknown): ModelFormOption | null {
  if (raw == null) return null;
  if (typeof raw !== 'object') {
    return { label: String(raw), value: raw as string | number | boolean };
  }
  const obj = raw as Record<string, unknown>;
  const value = (obj.value ?? obj.key ?? obj.id ?? obj.code ?? obj.label ?? obj.name) as
    | string
    | number
    | boolean;
  return {
    label: String(obj.label ?? obj.name ?? obj.title ?? value ?? ''),
    value
  };
}

function normalizeFormField(raw: unknown, idx: number): ModelFormField | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const field = String(obj.field ?? obj.key ?? obj.name ?? obj.code ?? `field_${idx + 1}`);
  const rawOptions = obj.options ?? obj.option_list ?? obj.values ?? obj.enum ?? [];
  const options: ModelFormOption[] = (
    Array.isArray(rawOptions)
      ? rawOptions
      : Object.entries(asObject(rawOptions)).map(([value, label]) => ({ value, label }))
  )
    .map(normalizeOption)
    .filter((o): o is ModelFormOption => o !== null);

  const minNum = Number(obj.min ?? obj.min_value);
  const maxNum = Number(obj.max ?? obj.max_value);
  const stepNum = Number(obj.step);

  return {
    field,
    label: String(obj.label ?? obj.title ?? obj.name ?? field),
    type: String(obj.type ?? obj.component ?? 'text').toLowerCase(),
    required:
      obj.required === true ||
      obj.is_required === true ||
      Number(obj.required) === 1 ||
      Number(obj.is_required) === 1,
    calcPoint: obj.calc_point === true || obj.calcPoint === true || Number(obj.calc_point) === 1,
    defaultValue: (obj.default ?? obj.default_value ?? obj.value) as
      | string
      | number
      | boolean
      | undefined,
    min: Number.isFinite(minNum) ? minNum : undefined,
    max: Number.isFinite(maxNum) ? maxNum : undefined,
    step: Number.isFinite(stepNum) && stepNum > 0 ? stepNum : undefined,
    options
  };
}

function normalizeRefSpec(raw: unknown, defaultSupported = false): ModelReferenceSpec {
  const obj = asObject(raw);
  const hasKeys = Object.keys(obj).length > 0;
  const maxFilesNum = Number(obj.max_files ?? obj.maxFiles);
  const minFilesNum = Number(obj.min_files ?? obj.minFiles);
  const isSupport =
    obj.is_support !== undefined
      ? obj.is_support === true || Number(obj.is_support) === 1
      : defaultSupported || (hasKeys && (!Number.isFinite(maxFilesNum) || maxFilesNum > 0));

  return {
    isSupport,
    minFiles: Number.isFinite(minFilesNum) ? minFilesNum : 0,
    maxFiles: Number.isFinite(maxFilesNum) ? maxFilesNum : isSupport ? 10 : 0,
    calcPoint: obj.calc_point === true || obj.calcPoint === true || Number(obj.calc_point) === 1,
    maxSize: Number.isFinite(Number(obj.max_size)) ? Number(obj.max_size) : undefined,
    maxDuration: Number.isFinite(Number(obj.max_duration)) ? Number(obj.max_duration) : undefined,
    minDuration: Number.isFinite(Number(obj.min_duration)) ? Number(obj.min_duration) : undefined
  };
}

export function normalizeVideoModelsCatalog(
  rawConfig: unknown,
  targetGenerateType = 6
): VideoModelSpec[] {
  const root = asObject(rawConfig);
  const listSource = Array.isArray(rawConfig)
    ? rawConfig
    : Array.isArray(root.groups)
      ? root.groups
      : Array.isArray(root.data)
        ? root.data
        : Array.isArray(root.list)
          ? root.list
          : [];

  const models: VideoModelSpec[] = [];

  for (const rawGroup of listSource) {
    const group = asObject(rawGroup);
    const groupId = Number(group.id ?? group.generate_type ?? group.generateType ?? targetGenerateType);
    if (groupId !== targetGenerateType) continue;
    const rawModels = Array.isArray(group.models) ? group.models : [];

    for (const rawModel of rawModels) {
      const m = asObject(rawModel);
      const modelCode = String(m.model_code ?? m.modelCode ?? m.code ?? '').trim();
      if (!modelCode) continue;

      const properties = {
        ...asObject(m.properties),
        ...asObject(m.custom_properties)
      };
      const rawForm = properties.form_config ?? properties.formConfig;
      const formConfig: ModelFormField[] = (
        Array.isArray(rawForm)
          ? rawForm.map((f, i) => normalizeFormField(f, i))
          : Object.entries(asObject(rawForm)).map(([field, cfg], i) =>
              normalizeFormField(typeof cfg === 'object' ? { field, ...asObject(cfg) } : { field, value: cfg }, i)
            )
      ).filter((f): f is ModelFormField => f !== null);

      const defaultParams = asObject(properties.default_params ?? properties.defaultParams);
      const durationField = formConfig.find(
        (f) => DURATION_FIELD_NAMES.has(f.field.toLowerCase()) || DURATION_RE.test(f.field) || DURATION_RE.test(f.label)
      );

      const durationOptions = (durationField?.options ?? [])
        .map((o) => Number(o.value))
        .filter((n) => Number.isFinite(n) && n > 0)
        .sort((a, b) => a - b);

      const minDur = durationOptions[0] ?? durationField?.min ?? 4;
      const maxDur = durationOptions.at(-1) ?? durationField?.max ?? Number(properties.max_duration ?? 15);
      const defaultDur = Number(durationField?.defaultValue ?? minDur);

      const refImages = normalizeRefSpec(properties.reference_images ?? properties.referenceImages, groupId === 6);
      if (!refImages.isSupport || refImages.maxFiles <= 0) continue;

      const promptConfig = asObject(properties.prompt);
      const promptMaxLength = Number(promptConfig.max_length ?? 11700);

      models.push({
        id: Number.isFinite(Number(m.id)) ? Number(m.id) : undefined,
        modelCode,
        name: String(m.name ?? m.model_name ?? modelCode).trim(),
        description: String(m.desc ?? m.description ?? ''),
        generateType: groupId,
        scene: Number(m.scene ?? 1),
        promptMaxLength: Number.isFinite(promptMaxLength) && promptMaxLength > 0 ? promptMaxLength : 11700,
        formConfig,
        defaultParams,
        referenceImages: refImages,
        referenceVideos: normalizeRefSpec(properties.reference_videos ?? properties.referenceVideos, false),
        referenceAudios: normalizeRefSpec(properties.reference_audios ?? properties.referenceAudios, false),
        duration: {
          field: durationField?.field ?? 'duration',
          min: minDur,
          max: maxDur,
          defaultValue: Number.isFinite(defaultDur) ? defaultDur : minDur,
          step: durationField?.step ?? 1,
          options: durationOptions
        }
      });
    }
  }

  return models;
}

export function requiresLingmengBinding(modelCode: string): boolean {
  return /^lingmeng-(?:v-)?mv-/i.test(modelCode);
}

export function lingmengBindType(modelCode: string): 1 | 2 {
  return /overseas/i.test(modelCode) ? 2 : 1;
}

export function coerceFieldValue(field: ModelFormField, raw: unknown): unknown {
  if (raw == null || raw === '') return raw;
  if (['boolean', 'switch', 'checkbox'].includes(field.type)) {
    if (typeof raw === 'boolean') return raw;
    return ['1', 'true', 'on', 'yes'].includes(String(raw).toLowerCase());
  }
  if (['number', 'integer', 'float', 'slider', 'range'].includes(field.type)) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  if (field.options.length > 0) {
    const exact = field.options.find((o) => String(o.value).toLowerCase() === String(raw).toLowerCase());
    if (exact) return exact.value;
    const byLabel = field.options.find((o) => o.label.toLowerCase() === String(raw).toLowerCase());
    if (byLabel) return byLabel.value;
  }
  return raw;
}

export function assertDurationSupported(model: VideoModelSpec, duration: number): number {
  const { min, max, options, step } = model.duration;
  if (!Number.isFinite(duration) || duration < min || duration > max) {
    throw new JiangxuError(
      'INVALID_INPUT',
      `模型 ${model.name} (${model.modelCode}) 仅支持 ${min}-${max} 秒，当前为 ${duration} 秒`
    );
  }
  if (options.length > 0 && !options.includes(duration)) {
    throw new JiangxuError(
      'INVALID_INPUT',
      `模型 ${model.name} (${model.modelCode}) 支持时长档位 ${options.join('/')} 秒，不支持 ${duration} 秒`
    );
  }
  if (options.length === 0 && step > 0) {
    const steps = (duration - min) / step;
    if (Math.abs(steps - Math.round(steps)) > 1e-9) {
      throw new JiangxuError(
        'INVALID_INPUT',
        `模型 ${model.name} (${model.modelCode}) 时长步长为 ${step} 秒，${duration} 秒无效`
      );
    }
  }
  return duration;
}

export function pickPreferredDuration(model: VideoModelSpec, estimatedSeconds: number): number {
  const target = Math.max(Math.ceil(estimatedSeconds), model.duration.min);
  if (model.duration.options.length > 0) {
    return model.duration.options.find((d) => d >= target) ?? model.duration.options.at(-1)!;
  }
  const snapped =
    model.duration.min + Math.ceil((target - model.duration.min) / model.duration.step) * model.duration.step;
  return Math.min(model.duration.max, Math.max(model.duration.min, snapped));
}

export interface DesiredModelProfile {
  modelCode?: string;
  aspectRatio?: string;
  resolution?: string;
  sound?: 'on' | 'off';
  amount?: number;
}

export function buildValidatedModelParams(
  model: VideoModelSpec,
  desired: DesiredModelProfile,
  duration: number
): Record<string, unknown> {
  assertDurationSupported(model, duration);
  const params: Record<string, unknown> = { ...model.defaultParams };

  for (const field of model.formConfig) {
    if (field.defaultValue !== undefined) {
      params[field.field] = coerceFieldValue(field, field.defaultValue);
    }
  }

  const overrides: Array<[RegExp, unknown]> = [
    [/^(?:aspect_ratio|ratio|video_ratio|size)$/i, desired.aspectRatio],
    [/^resolution$/i, desired.resolution],
    [/^(?:sound|generate_audio|audio)$/i, desired.sound],
    [/^(?:amount|qty|count|num)$/i, desired.amount ?? 1]
  ];

  for (const [pattern, rawVal] of overrides) {
    if (rawVal === undefined || rawVal === '') continue;
    const field = model.formConfig.find((f) => pattern.test(f.field));
    if (!field) continue;
    const coerced = coerceFieldValue(field, rawVal);
    if (
      field.options.length > 0 &&
      !field.options.some((o) => String(o.value).toLowerCase() === String(coerced).toLowerCase())
    ) {
      throw new JiangxuError(
        'INVALID_INPUT',
        `模型 ${model.name} (${model.modelCode}) 不支持 ${field.field}=${String(rawVal)}`
      );
    }
    params[field.field] = coerced;
  }

  params[model.duration.field] = duration;

  for (const field of model.formConfig) {
    if (field.required && (params[field.field] === undefined || params[field.field] === '')) {
      throw new JiangxuError(
        'INVALID_INPUT',
        `模型 ${model.name} (${model.modelCode}) 缺少必填参数 ${field.label} (${field.field})`
      );
    }
  }

  return params;
}

export function buildPointsEstimatePayload(
  model: VideoModelSpec,
  params: Record<string, unknown>,
  referenceImages: string[],
  referenceVideos: string[] = [],
  referenceAudios: string[] = []
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model_code: model.modelCode,
    reference_images: referenceImages,
    reference_videos: referenceVideos,
    reference_audios: referenceAudios
  };

  for (const field of model.formConfig) {
    if ((field.calcPoint || field.required) && params[field.field] !== undefined) {
      payload[field.field] = params[field.field];
    }
  }
  return payload;
}

export function resolveModelForShot(
  pool: VideoModelSpec[],
  estimatedSeconds: number,
  refImageCount: number,
  promptLength: number,
  desired: DesiredModelProfile,
  preferredDurationLadder?: number[]
): { model: VideoModelSpec; duration: number; params: Record<string, unknown> } | null {
  // Prefer explicit modelCode; otherwise prefer models by code stability rather than fragile display names.
  const candidates = desired.modelCode
    ? pool.filter((m) => m.modelCode === desired.modelCode)
    : pool;

  const ranked: Array<{ model: VideoModelSpec; duration: number; params: Record<string, unknown>; waste: number }> = [];

  for (const model of candidates) {
    if (refImageCount < model.referenceImages.minFiles || refImageCount > model.referenceImages.maxFiles) {
      continue;
    }
    if (promptLength > model.promptMaxLength) continue;

    const durationsToTry =
      preferredDurationLadder && preferredDurationLadder.length > 0
        ? preferredDurationLadder
        : [pickPreferredDuration(model, estimatedSeconds)];

    for (const d of durationsToTry) {
      if (d < estimatedSeconds && durationsToTry.length > 1) continue;
      try {
        const params = buildValidatedModelParams(model, desired, d);
        ranked.push({ model, duration: d, params, waste: Math.max(0, d - estimatedSeconds) });
        break;
      } catch {
        // Try next duration or model
      }
    }
  }

  ranked.sort((a, b) => a.waste - b.waste);
  const winner = ranked[0];
  return winner ? { model: winner.model, duration: winner.duration, params: winner.params } : null;
}
