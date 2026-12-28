import * as React from 'react';
import { RHYTHM } from '../core/rhythm.ts';
import type { StudioViewSnapshot } from '../shared/types.ts';
import { formatEpisodeSelection } from '../shared/episodes.ts';

/**
 * Plan option form state. `applySnapshot` copies persisted options from a
 * workspace view into the form; on workspace change it first restores the
 * defaults so one project's settings never leak into another.
 */
export function usePlanForm() {
  const [script, setScript] = React.useState('');
  const [mode, setMode] = React.useState<'workbench' | 'flexible'>('workbench');
  const [templateId, setTemplateId] = React.useState('');
  const [modelCode, setModelCode] = React.useState('');
  const [aspectRatio, setAspectRatio] = React.useState('9:16');
  const [resolution, setResolution] = React.useState('480p');
  const [maxSeconds, setMaxSeconds] = React.useState<number>(RHYTHM.maxSegmentSeconds);
  const [episodeInput, setEpisodeInput] = React.useState('');
  const [outputDirInput, setOutputDirInput] = React.useState('匠序/成片与尾帧');
  const [snippetStrategy, setSnippetStrategy] = React.useState<'episode' | 'dedicated'>('episode');
  const [allowMissing, setAllowMissing] = React.useState(false);

  // Read the values from the current render without adding them to callback deps.
  const latest = React.useRef({ script, templateId });
  latest.current = { script, templateId };

  const applySnapshot = React.useCallback((snapshot: StudioViewSnapshot, changed: boolean) => {
    if (changed) {
      setScript(snapshot.scripts[0] ?? '');
      setTemplateId(snapshot.templates[0]?.id ?? '');
      setMode('workbench');
      setAspectRatio('9:16');
      setMaxSeconds(RHYTHM.maxSegmentSeconds);
      setResolution('480p');
      setModelCode('');
    }
    if (snapshot.scripts.length > 0) {
      if (!latest.current.script || !snapshot.scripts.includes(latest.current.script)) {
        setScript(snapshot.scripts[0]!);
      }
    } else {
      setScript('');
    }
    if (snapshot.templates.length > 0 && !latest.current.templateId) {
      setTemplateId(snapshot.templates[0]!.id);
    }
    if (snapshot.options) {
      const o = snapshot.options;
      if (o.mode) setMode(o.mode);
      if (o.templateId) setTemplateId(o.templateId);
      setModelCode(o.modelCode ?? '');
      if (o.aspectRatio) setAspectRatio(o.aspectRatio);
      if (o.resolution) setResolution(o.resolution);
      if (o.maxSeconds) setMaxSeconds(o.maxSeconds);
      if (o.script && snapshot.scripts.includes(o.script)) setScript(o.script);
      setEpisodeInput(formatEpisodeSelection(o.episodeSelection));
      setOutputDirInput(o.outputDir || '匠序/成片与尾帧');
      setSnippetStrategy(o.snippetStrategy === 'dedicated' ? 'dedicated' : 'episode');
      setAllowMissing(Boolean(o.allowMissingAssets));
    }
  }, []);

  return {
    script,
    setScript,
    mode,
    setMode,
    templateId,
    setTemplateId,
    modelCode,
    setModelCode,
    aspectRatio,
    setAspectRatio,
    resolution,
    setResolution,
    maxSeconds,
    setMaxSeconds,
    episodeInput,
    setEpisodeInput,
    outputDirInput,
    setOutputDirInput,
    snippetStrategy,
    setSnippetStrategy,
    allowMissing,
    setAllowMissing,
    applySnapshot
  };
}
