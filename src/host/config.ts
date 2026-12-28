import { RHYTHM } from '../core/rhythm.ts';

export interface JiangxuConfig {
  /** Optional FFmpeg executable absolute path for tail-frame extraction */
  ffmpegPath?: string;
  /** Optional custom prompt templates file path */
  templatesFile?: string;
  /** Extra trusted media hosts (hostnames only) */
  extraMediaHosts?: string[];
  /** Default max segment duration in seconds */
  defaultMaxSeconds?: number;
  /** Default output resolution */
  defaultResolution?: string;
  /** Default aspect ratio */
  defaultAspectRatio?: string;
  /** Default prompt template ID */
  defaultTemplateId?: string;
}

export const DEFAULT_CONFIG: Required<
  Pick<JiangxuConfig, 'defaultMaxSeconds' | 'defaultResolution' | 'defaultAspectRatio' | 'defaultTemplateId'>
> = {
  defaultMaxSeconds: RHYTHM.maxSegmentSeconds,
  defaultResolution: '480p',
  defaultAspectRatio: '9:16',
  defaultTemplateId: 'realistic-cn-vertical'
};

export function resolveConfig(raw: Partial<JiangxuConfig> | undefined): JiangxuConfig & typeof DEFAULT_CONFIG {
  return {
    ...DEFAULT_CONFIG,
    ...(raw ?? {})
  };
}
