// Apple-inspired visual layer, appended last so it wins over the base component styles.
// Direction: native macOS/iOS creative app — translucent chrome, soft white surfaces,
// one blue accent, SF-style typography, calm spacing and rounded geometry.
export const APPLE_CSS = `
.jx-root {
  --jx-font: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Segoe UI", sans-serif;
  --jx-ocean: color-mix(in srgb, #0071e3 72%, var(--dsw-alias-state-business-primary));
  --jx-accent: var(--jx-ocean);
  --jx-accent-text: color-mix(in srgb, var(--jx-accent) 74%, var(--dsw-alias-label-primary));
  --jx-blue: var(--jx-ocean);
  --jx-night: #0a0a0c;
  --jx-dark: #16161a;
  --jx-dusk: #1d1d22;
  --jx-mint: #30d158;
  --jx-gold: #ff9f0a;
  --jx-amber: color-mix(in srgb, #ff9f0a 52%, var(--dsw-alias-label-primary));
  --jx-red: #ff3b30;
  --jx-purple: #5e5ce6;
  --jx-fog: #c7c7cc;
  --jx-low: color-mix(in srgb, var(--dsw-alias-label-primary) 78%, transparent);
  --jx-surface: var(--dsw-alias-bg-layer-1);
  --jx-floor: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--dsw-alias-bg-module-platform));
  --jx-panel: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--dsw-alias-bg-layer-1));
  --jx-rule: color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
  --jx-soft: color-mix(in srgb, var(--jx-ocean) 10%, var(--dsw-alias-bg-layer-1));
  --jx-grid: var(--jx-rule);
  --jx-edge: color-mix(in srgb, var(--dsw-alias-label-primary) 12%, transparent);
  --jx-mono: ui-monospace, "SF Mono", Menlo, Consolas, "Microsoft YaHei", monospace;
  --jx-corner: 18px;
  --jx-pad: 20px;
  --jx-gap: 16px;
  --jx-inset: 20px;
  --jx-control: 38px;
  --jx-shadow: 0 1px 2px color-mix(in srgb, #000 5%, transparent), 0 10px 30px color-mix(in srgb, #000 8%, transparent);
  font: 14px/1.5 var(--jx-font);
  letter-spacing: -0.006em;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  background: var(--jx-floor);
}
.jx-root :is(h2, h3, h4) { letter-spacing: -0.02em; }
.jx-root .jx-muted { color: var(--jx-low); font-size: 12.5px; line-height: 1.55; }
.jx-root .jx-warn { color: var(--jx-amber); font-size: 12.5px; }
.jx-root .jx-label { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; color: var(--jx-ink); }
.jx-root .jx-label svg { color: var(--jx-accent); }

/* Controls: filled capsules, Apple blue primary, filled inputs with blue focus ring. */
.jx-root .jx-btn, .jx-root .jx-chip {
  border: 0;
  border-radius: 10px;
  background: color-mix(in srgb, var(--jx-ink) 7%, var(--jx-surface));
  color: var(--jx-ink);
  font-size: 14px;
  font-weight: 500;
  min-height: 38px;
  padding: 8px 16px;
  transition: background-color .18s ease, color .18s ease, transform .12s ease, box-shadow .18s ease;
}
.jx-root .jx-chip { border-radius: 999px; min-height: 30px; padding: 5px 12px; font-size: 12.5px; }
.jx-root :is(.jx-btn, .jx-chip):not(:disabled):hover { background: color-mix(in srgb, var(--jx-ink) 12%, var(--jx-surface)); color: var(--jx-ink); border-color: transparent; }
.jx-root :is(.jx-btn, .jx-chip):not(:disabled):active { transform: scale(.97); }
.jx-root .jx-chip[data-active=true] { background: var(--jx-soft); color: var(--jx-accent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--jx-accent) 30%, transparent); }
.jx-root .jx-btn.jx-btn-primary { background: var(--jx-accent); color: #fff; box-shadow: 0 1px 2px color-mix(in srgb, #000 12%, transparent), 0 6px 16px color-mix(in srgb, var(--jx-accent) 26%, transparent); font-weight: 600; }
.jx-root .jx-btn.jx-btn-primary:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-accent) 86%, #000); color: #fff; }
.jx-root .jx-input, .jx-root .jx-select, .jx-root .jx-textarea {
  border: 1px solid transparent;
  border-radius: 10px;
  background: color-mix(in srgb, var(--jx-ink) 5%, var(--jx-surface));
  color: var(--jx-ink);
  font-size: 14px;
  min-height: 38px;
  padding: 9px 12px;
  transition: background-color .18s ease, box-shadow .18s ease, border-color .18s ease;
}
.jx-root .jx-textarea { font-size: 15px; line-height: 1.7; padding: 12px 14px; border-radius: 12px; }
.jx-root :is(.jx-select, .jx-input, .jx-textarea):focus-visible { border-color: var(--jx-accent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--jx-accent) 18%, transparent); outline: none; }
.jx-root :is(button, textarea, select, input, summary, [tabindex]):focus-visible { outline: 2px solid color-mix(in srgb, var(--jx-accent) 70%, transparent); outline-offset: 2px; }
.jx-root input[type=checkbox] { accent-color: var(--jx-accent); width: 17px; height: 17px; }
.jx-root .jx-badge { border: 0; border-radius: 999px; background: color-mix(in srgb, var(--jx-ink) 6%, var(--jx-surface)); color: var(--jx-low); font-size: 11.5px; padding: 3px 10px; }
.jx-root .jx-pre { background: var(--jx-panel); border-radius: 12px; font-size: 12.5px; line-height: 1.65; padding: 14px; }

/* Surfaces: borderless white cards with soft elevation. */
.jx-root .jx-card { border: 0; border-radius: 20px; padding: 20px; gap: 14px; background: var(--jx-surface); box-shadow: none; }
.jx-root .jx-note, .jx-root .jx-loading { border: 0; border-radius: 14px; background: color-mix(in srgb, var(--jx-accent) 8%, var(--jx-surface)); color: var(--jx-accent-text); padding: 12px 16px; font-size: 13px; }
.jx-root .jx-note.jx-warn { background: color-mix(in srgb, var(--jx-amber) 12%, var(--jx-surface)); color: var(--jx-amber); }
.jx-root > .jx-note[role=alert] { background: var(--jx-surface); color: var(--jx-red); box-shadow: var(--jx-shadow); border-radius: 14px; }
.jx-loading span { border-radius: 999px; background: color-mix(in srgb, var(--jx-night) 88%, transparent); backdrop-filter: blur(16px); padding: 9px 18px; font-size: 13px; }
.jx-root .jx-advanced { border-radius: 12px; background: var(--jx-panel); }

/* Chrome: glass masthead with a segmented navigation bar. */
.jx-root .jx-mast { position: sticky; top: 0; z-index: 30; background: color-mix(in srgb, var(--jx-surface) 74%, transparent); backdrop-filter: saturate(180%) blur(24px); -webkit-backdrop-filter: saturate(180%) blur(24px); border-bottom: 1px solid var(--jx-rule); }
.jx-mast-band { background: transparent; color: var(--jx-ink); }
.jx-root .jx-headline { padding-block: 10px; min-height: 60px; }
.jx-root .jx-signature { border-right: 1px solid var(--jx-rule); padding-right: 16px; gap: 8px; }
.jx-root .jx-signature b { color: var(--jx-ink); font-size: 19px; font-weight: 650; letter-spacing: -0.02em; line-height: 1.1; }
.jx-root .jx-signature span { color: var(--jx-low); font: 600 11px var(--jx-font); letter-spacing: .12em; }
.jx-root .jx-project h2 { color: var(--jx-ink); font-size: 17px; font-weight: 600; letter-spacing: -0.02em; }
.jx-root .jx-project > div { color: var(--jx-low); font-size: 12px; gap: 8px; }
.jx-root .jx-project > div b { color: var(--jx-amber); }
.jx-root .jx-net { color: var(--jx-low); font-size: 12.5px; }
.jx-root .jx-net strong { color: var(--jx-ink); font: 600 12.5px var(--jx-font); border-inline-start-color: var(--jx-rule); }
.jx-root .jx-net i { background: #ff9f0a; }
.jx-root .jx-net[data-online=true] i { background: #34c759; box-shadow: 0 0 0 4px color-mix(in srgb, #34c759 14%, transparent); }
.jx-root .jx-head-action { border: 0; border-radius: 999px; background: color-mix(in srgb, var(--jx-ink) 6%, transparent); color: var(--jx-ink); font-size: 13px; font-weight: 500; min-height: 34px; padding: 7px 14px; }
.jx-root .jx-head-action:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-ink) 11%, transparent); color: var(--jx-ink); }
.jx-root .jx-head-action.jx-show { background: var(--jx-accent); color: #fff; font-weight: 600; padding-inline: 16px; }
.jx-root .jx-head-action.jx-show:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-accent) 86%, #000); color: #fff; }
.jx-root .jx-navbar { padding-block: 6px 8px; }
.jx-root .jx-nav { background: color-mix(in srgb, var(--jx-ink) 5%, transparent); border-radius: 12px; padding: 3px; gap: 2px; }
.jx-root .jx-nav button { border-radius: 9px; min-height: 34px; padding: 5px 10px; color: var(--jx-low); font-size: 13px; font-weight: 500; transition: background-color .18s ease, color .18s ease, box-shadow .18s ease; }
.jx-root .jx-nav button:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-ink) 5%, transparent); color: var(--jx-ink); }
.jx-root .jx-nav button[aria-current=page] { background: var(--jx-surface); color: var(--jx-ink); font-weight: 600; box-shadow: 0 1px 3px color-mix(in srgb, #000 14%, transparent); }
.jx-root .jx-nav button[aria-current=page]::after { display: none; }
.jx-root .jx-nav small { background: color-mix(in srgb, var(--jx-accent) 12%, transparent); color: var(--jx-accent); border-radius: 999px; font: 600 11px var(--jx-font); padding: 1px 7px; }
.jx-root .jx-nav button[aria-current=page] small { background: color-mix(in srgb, var(--jx-accent) 12%, transparent); }
.jx-root .jx-overview b { color: var(--jx-ink); font-family: var(--jx-font); font-weight: 600; }
.jx-root .jx-meter { background: var(--jx-rule); height: 4px; border-radius: 999px; }
.jx-root .jx-meter i { background: var(--jx-accent); border-radius: 999px; }
.jx-root .jx-section { padding-block: 18px 24px; }

/* Shot header. */
.jx-root .jx-slug b { background: var(--jx-accent); color: #fff; border-radius: 9px; font: 600 14px var(--jx-font); min-height: 30px; min-width: 70px; }
.jx-root .jx-slug small { color: var(--jx-low); font: 500 12px var(--jx-font); }
.jx-root .jx-slate-name h3 { color: var(--jx-ink); font-size: clamp(18px, 1.6cqi, 24px); font-weight: 650; letter-spacing: -0.02em; }
.jx-root .jx-slate-name h3 em { background: color-mix(in srgb, var(--jx-ink) 6%, transparent); color: var(--jx-low); border-radius: 6px; font-size: 11.5px; font-weight: 500; }
.jx-root .jx-slate-name > span { color: var(--jx-low); font-size: 12.5px; }
.jx-root .jx-state { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; font-size: 12px; font-weight: 600; padding: 4px 12px; background: color-mix(in srgb, var(--state-tone, var(--jx-amber)) 15%, var(--jx-surface)); color: color-mix(in srgb, var(--state-tone, var(--jx-amber)) 68%, var(--jx-ink)); }
.jx-root .jx-state::before { background: var(--state-tone, var(--jx-amber)); }
.jx-root .jx-state[data-tone=active] { --state-tone: var(--jx-blue); }
.jx-root .jx-state[data-tone=ok] { --state-tone: var(--jx-accent); }
.jx-root .jx-state[data-tone=error] { --state-tone: var(--jx-red); }
.jx-root .jx-state[data-tone=wait] { --state-tone: var(--jx-purple); }
.jx-root .jx-state[data-tone=warn] { --state-tone: var(--jx-amber); }
.jx-root .jx-steppers button { border: 0; border-radius: 10px; width: 34px; background: color-mix(in srgb, var(--jx-ink) 6%, transparent); color: var(--jx-ink); }
.jx-root .jx-steppers button:hover:not(:disabled) { background: var(--jx-accent); color: #fff; }

/* Board: rounded browser, notes and monitor surfaces. */
.jx-root .jx-browser, .jx-root .jx-notes { border: 0; border-radius: 20px; background: var(--jx-surface); box-shadow: none; }
.jx-root .jx-shot-tools { border-bottom: 1px solid var(--jx-rule); }
.jx-root .jx-shot-search { border: 0; border-radius: 10px; background: color-mix(in srgb, var(--jx-ink) 5%, var(--jx-surface)); min-height: 32px; }
.jx-root .jx-browser .jx-select { border: 0; border-radius: 10px; background: color-mix(in srgb, var(--jx-ink) 5%, var(--jx-surface)); }
.jx-root .jx-shot-row { border: 0; border-radius: 14px; background: color-mix(in srgb, var(--jx-ink) 3%, transparent); }
.jx-root .jx-shot-row:hover { background: color-mix(in srgb, var(--jx-ink) 6%, transparent); }
.jx-root .jx-shot-row[data-current=true] { background: var(--jx-soft); border: 0; box-shadow: none; }
.jx-root .jx-shot-meta strong { font-weight: 650; }
.jx-root .jx-shot-meta b { font-weight: 500; }
.jx-root .jx-shot-locate { border-radius: 999px; background: var(--jx-soft); padding: 0 10px; }
.jx-root .jx-monitor { border-radius: 20px; box-shadow: 0 18px 50px color-mix(in srgb, #000 30%, transparent); }
.jx-root .jx-monitor header { background: color-mix(in srgb, var(--jx-dusk) 86%, transparent); border-bottom: 1px solid color-mix(in srgb, #fff 8%, transparent); }
.jx-root .jx-monitor footer { border-top: 1px solid color-mix(in srgb, #fff 6%, transparent); }
.jx-root .jx-monitor header button, .jx-root .jx-monitor footer .jx-steppers button { border: 0; border-radius: 8px; background: color-mix(in srgb, #fff 9%, transparent); color: #fff; }
.jx-root .jx-monitor :is(header, footer) button:hover:not(:disabled) { background: color-mix(in srgb, #fff 18%, transparent); color: #fff; }
.jx-root .jx-empty-frame { background: color-mix(in srgb, #fff 4%, transparent); }
.jx-root .jx-cue { border-radius: 999px; padding: 2px 9px; font-weight: 600; }
.jx-root .jx-tabs { border-bottom: 1px solid var(--jx-rule); padding: 6px; gap: 4px; }
.jx-root .jx-tabs button { border-radius: 9px; font-weight: 500; color: var(--jx-low); }
.jx-root .jx-tabs button:hover { background: color-mix(in srgb, var(--jx-ink) 5%, transparent); }
.jx-root .jx-tabs button[aria-pressed=true] { background: color-mix(in srgb, var(--jx-ink) 7%, transparent); color: var(--jx-ink); font-weight: 600; }
.jx-root .jx-paper p { color: var(--jx-ink); font-size: 14.5px; line-height: 1.8; }
.jx-root .jx-paper p[data-speech=true] { background: color-mix(in srgb, var(--jx-accent) 6%, var(--jx-surface)); border-inline-start: 3px solid var(--jx-accent); border-radius: 0 10px 10px 0; }
.jx-root .jx-paper b { color: var(--jx-accent); }
.jx-root .jx-paper time { background: color-mix(in srgb, var(--jx-ink) 6%, transparent); color: var(--jx-low); font: 500 12px var(--jx-font); border-radius: 6px; }
.jx-root .jx-note-foot { border-top: 1px solid var(--jx-rule); }
.jx-root .jx-bins { border: 0; border-radius: 20px; background: transparent; box-shadow: none; padding: 0 16px 14px; }
.jx-root .jx-cell { border: 0; border-radius: 14px; background: transparent; overflow: hidden; }
.jx-root .jx-cell:hover { background: color-mix(in srgb, var(--jx-ink) 4%, transparent); }
.jx-root .jx-cell[data-focused=true] .jx-cell-foot { background: transparent; }
.jx-root .jx-cell[data-focused=true] { border-color: transparent; box-shadow: 0 0 0 2px var(--jx-accent); }
.jx-root .jx-cell-photo { background: color-mix(in srgb, var(--jx-ink) 7%, var(--jx-surface)); }
.jx-root .jx-kind, .jx-root .jx-suggest { border-radius: 999px; padding: 2px 8px; font-weight: 600; font-size: 11px; }
.jx-root .jx-cutlist { border-radius: 18px; }
.jx-root .jx-cuts button { border-radius: 10px; }
.jx-root .jx-dock { border: 0; border-radius: 18px; background: var(--jx-surface); box-shadow: none; padding: 12px 16px; }
.jx-root .jx-dock .jx-btn { border-radius: 10px; background: var(--jx-accent); color: #fff; }
.jx-root .jx-dock .jx-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-accent) 86%, #000); color: #fff; }
.jx-root .jx-edit summary, .jx-root .jx-reports > summary { font-weight: 600; font-size: 15px; letter-spacing: -0.01em; }
.jx-root .jx-picker { border: 0; border-radius: 20px; box-shadow: var(--jx-shadow); background: var(--jx-surface); }

/* Setup hero and fields. */
.jx-root .jx-start { border-radius: 24px; background: radial-gradient(120% 140% at 100% 0%, color-mix(in srgb, var(--jx-accent) 18%, transparent), transparent 62%), var(--jx-surface); color: var(--jx-ink); box-shadow: none; }
.jx-root .jx-start-brand h2 { font-weight: 650; letter-spacing: -0.02em; }
.jx-root .jx-start-brand p { color: var(--jx-low); font-size: 14.5px; }
.jx-root .jx-kicker { color: var(--jx-accent); font: 600 11px var(--jx-font); letter-spacing: .14em; }
.jx-root .jx-shortcuts button { border: 0; border-radius: 14px; background: color-mix(in srgb, var(--jx-ink) 4%, transparent); color: var(--jx-ink); }
.jx-root .jx-shortcuts button:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-accent) 10%, transparent); border-color: transparent; }
.jx-root .jx-shortcuts small { color: var(--jx-low); }
.jx-root .jx-project-no { color: var(--jx-accent); font: 600 15px var(--jx-font); }
.jx-root .jx-start-art { color: var(--jx-accent); }
.jx-root .jx-setup-options > .jx-btn-primary { min-height: 44px; font-size: 15px; border-radius: 12px; }
.jx-root :is(.jx-setup, .jx-upload) label:not(.jx-row) { color: var(--jx-low); font-size: 12px; font-weight: 500; }

/* Production and queue. */
.jx-root .jx-queue-stats { background: color-mix(in srgb, var(--jx-ink) 5%, var(--jx-surface)); color: var(--jx-low); border-radius: 16px; padding: 16px 12px; }
.jx-root .jx-queue-stats strong { font: 600 24px var(--jx-font); letter-spacing: -0.02em; color: var(--jx-ink); }
.jx-root .jx-queue-stats span { color: var(--jx-low); }
.jx-root .jx-queue-stats [data-state=running] { --bar: var(--jx-blue); }
.jx-root .jx-queue-stats [data-state=waiting] { --bar: var(--jx-amber); }
.jx-root .jx-queue-stats [data-state=review] { --bar: var(--jx-purple); }
.jx-root .jx-queue-stats [data-state=done] { --bar: var(--jx-accent); }
.jx-root .jx-shot-locate, .jx-root .jx-shot-row[data-current=true] .jx-shot-meta strong, .jx-root .jx-shot-pages button, .jx-root .jx-index-toggle, .jx-root .jx-numeric, .jx-root .jx-lib-heading b, .jx-root .jx-lib-shell button.jx-lib-clear, .jx-root .jx-lib-in-use, .jx-root .jx-lib-extra, .jx-root .jx-jobs-line b, .jx-root .jx-jobs-line strong svg, .jx-root .jx-jobs-downloads .jx-btn, .jx-root .jx-lib-jump, .jx-root .jx-lib-target button { color: var(--jx-accent-text); }
.jx-root .jx-quote { border: 1px solid color-mix(in srgb, var(--jx-accent) 35%, transparent); }
.jx-root .jx-quote .jx-btn-primary { background: var(--jx-accent); color: #fff; }
.jx-root .jx-batch-picks .jx-btn { border-radius: 12px; }
.jx-root .jx-preview .jx-preview-stage { border-radius: 16px; background: var(--jx-night); }

/* Library page. */
.jx-root .jx-lib-heading strong { font-size: 20px; font-weight: 650; letter-spacing: -0.02em; }
.jx-root .jx-lib-mark { border-radius: 10px; background: color-mix(in srgb, var(--jx-ink) 6%, transparent); color: var(--jx-accent); }
.jx-root .jx-lib-tabs, .jx-root .jx-lib-sources { border: 0; border-radius: 12px; background: color-mix(in srgb, var(--jx-ink) 5%, transparent); padding: 3px; }
.jx-root .jx-lib-shell :is(.jx-lib-tabs, .jx-lib-sources) button { border: 0; border-radius: 9px; background: transparent; color: var(--jx-low); }
.jx-root .jx-lib-shell .jx-lib-tabs button:is(:hover, [aria-pressed=true]), .jx-root .jx-lib-shell .jx-lib-sources button:is(:hover, [aria-pressed=true]) { background: var(--jx-surface); border-color: transparent; color: var(--jx-ink); box-shadow: 0 1px 3px color-mix(in srgb, #000 14%, transparent); }
.jx-root .jx-lib-shell :is(.jx-lib-tabs, .jx-lib-sources) button[aria-pressed=true] { font-weight: 600; box-shadow: 0 1px 3px color-mix(in srgb, #000 14%, transparent); }
.jx-root .jx-lib-shell .jx-lib-kinds button { border: 0; border-radius: 12px; background: color-mix(in srgb, var(--jx-ink) 4%, transparent); }
.jx-root .jx-lib-shell .jx-lib-kinds button:is(:hover, [aria-pressed=true]) { border-color: transparent; background: color-mix(in srgb, var(--jx-ink) 8%, transparent); }
.jx-root .jx-lib-kinds span { border-radius: 9px; background: color-mix(in srgb, var(--jx-ink) 6%, transparent); color: var(--jx-lib-tone); }
.jx-root .jx-lib-photo { border: 0; border-radius: 18px; background: var(--jx-surface); box-shadow: none; overflow: hidden; }
.jx-root .jx-lib-photo:is(:hover, :focus-within) { border-color: transparent; box-shadow: 0 0 0 2px color-mix(in srgb, var(--jx-accent) 40%, transparent); }
.jx-root .jx-lib-frame { background: color-mix(in srgb, var(--jx-ink) 7%, var(--jx-surface)); }
.jx-root .jx-lib-origin { border: 0; border-radius: 999px; background: color-mix(in srgb, var(--jx-night) 74%, transparent); backdrop-filter: blur(12px); }
.jx-root .jx-lib-caption > strong { font-weight: 600; }
.jx-root .jx-lib-actions { border-top: 1px solid var(--jx-rule); }
.jx-root .jx-lib-target, .jx-root .jx-lib-guidance { border-radius: 12px; background: var(--jx-panel); }
.jx-root .jx-lib-blank, .jx-root .jx-jobs-blank { border: 0; border-radius: 16px; background: var(--jx-panel); }

/* Delivery and receipts. */
.jx-root .jx-jobs-bar { border-radius: 20px; background: color-mix(in srgb, var(--jx-ink) 5%, var(--jx-surface)); color: var(--jx-ink); box-shadow: none; }
.jx-root .jx-jobs-line strong { font-size: 18px; font-weight: 650; letter-spacing: -0.02em; color: var(--jx-ink); }
.jx-root .jx-jobs-line strong svg, .jx-root .jx-jobs-line b { color: var(--jx-accent); }
.jx-root .jx-jobs-line label { color: var(--jx-low); }
.jx-root .jx-jobs-line .jx-btn { border: 0; border-radius: 10px; background: var(--jx-accent); color: #fff; font-weight: 600; }
.jx-root .jx-jobs-line .jx-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-accent) 86%, #000); color: #fff; }
.jx-root .jx-jobs-poll { color: var(--jx-low); }
.jx-root .jx-jobs-poll span:first-child { color: var(--jx-accent); }
.jx-root .jx-jobs-tools > div { border: 0; border-radius: 18px; background: var(--jx-surface); box-shadow: none; }
.jx-root .jx-jobs-tools span { color: var(--jx-low); }
.jx-root .jx-jobs-downloads .jx-btn { border-radius: 10px; background: var(--jx-soft); color: var(--jx-accent); }
.jx-root .jx-jobs-tail .jx-btn { border-radius: 10px; }
.jx-root .jx-jobs-alert, .jx-root .jx-jobs-report { border-radius: 12px; }
.jx-root .jx-jobs-list .jx-jobs-groups button { border: 0; border-radius: 12px; background: color-mix(in srgb, currentColor 7%, transparent); font-weight: 500; }
.jx-root .jx-jobs-list .jx-jobs-groups button:is(:hover, [aria-pressed=true]) { border-color: transparent; background: color-mix(in srgb, currentColor 11%, transparent); box-shadow: none; }
.jx-root .jx-jobs-list .jx-jobs-groups button[aria-pressed=true] { font-weight: 600; box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 40%, transparent); }
.jx-root .jx-jobs-section h4 { border-radius: 10px; background: color-mix(in srgb, currentColor 8%, transparent); font-weight: 600; }
.jx-root .jx-jobs-record { border-radius: 14px; padding: 14px; }
.jx-root .jx-jobs-record:is(:hover, :focus-within) { background: var(--jx-panel); }
.jx-root .jx-jobs-media a { border: 0; border-radius: 10px; background: var(--jx-soft); color: var(--jx-accent); font-weight: 600; }
.jx-root .jx-jobs-version { border-radius: 999px; background: var(--jx-panel); }
.jx-root .jx-jobs-filters .jx-select, .jx-root .jx-jobs-filters .jx-input { border-radius: 10px; }

/* Archive. */
.jx-root .jx-shelf-head { border: 0; border-radius: 20px; background: var(--jx-surface); color: var(--jx-ink); box-shadow: none; }
.jx-root .jx-shelf-head h2 { color: var(--jx-ink); font-size: 20px; font-weight: 650; letter-spacing: -0.02em; }
.jx-root .jx-shelf-head h2 svg { color: var(--jx-accent); }
.jx-root .jx-shelf-head p { color: var(--jx-low); }
.jx-root .jx-shelf-tabs { border: 0; border-radius: 12px; background: color-mix(in srgb, var(--jx-ink) 5%, transparent); padding: 3px; }
.jx-root .jx-shelf-tabs button { border: 0; border-radius: 9px; background: transparent; color: var(--jx-low); }
.jx-root .jx-shelf-tabs button[aria-pressed=true] { background: var(--jx-surface); border-color: transparent; color: var(--jx-ink); box-shadow: 0 1px 3px color-mix(in srgb, #000 14%, transparent); font-weight: 600; }
.jx-root .jx-shelf-item { border-top: 1px solid var(--jx-rule); }
.jx-root .jx-shelf-item[data-active=true] { background: var(--jx-soft); box-shadow: none; }
.jx-root .jx-shelf-icon, .jx-root .jx-shelf-tags b { border-radius: 12px; }
.jx-root .jx-shelf-icon { background: color-mix(in srgb, var(--jx-ink) 5%, transparent); color: var(--jx-tag); }
.jx-root .jx-shelf-paper { border-radius: 14px; background: var(--jx-panel); }
.jx-root .jx-shelf-pager button { border-radius: 10px; }

/* Thumbnails and preview dialog. */
.jx-root .jx-thumb { border: 0; border-radius: 10px; background: color-mix(in srgb, var(--jx-ink) 7%, var(--jx-surface)); }
.jx-root .jx-thumb:hover { border-color: transparent; box-shadow: 0 0 0 2px color-mix(in srgb, var(--jx-accent) 45%, transparent); }
.jx-root dialog.jx-preview { border: 0; border-radius: 20px; padding: 16px; box-shadow: 0 24px 80px color-mix(in srgb, #000 35%, transparent); }
.jx-root .jx-preview .jx-preview-stage { border-radius: 14px; }
.jx-root .jx-preview-header strong { font-weight: 600; }
.jx-root .jx-preview-tools output { font: 600 13px var(--jx-font); }



/* Setup: professional workspace loader and aligned Lingju project browser. */
.jx-root .jx-card-head { display:flex; align-items:center; justify-content:space-between; gap:10px; min-width:0; }
.jx-root .jx-status-pill, .jx-root .jx-count-pill { display:inline-flex; align-items:center; gap:6px; border-radius:999px; padding:3px 10px; font-size:11.5px; font-weight:600; color:var(--jx-low); background:color-mix(in srgb, var(--jx-ink) 6%, transparent); white-space:nowrap; flex:none; }
.jx-root .jx-status-pill[data-on=true] { color:var(--jx-ink); }
.jx-root .jx-status-pill[data-on=true]::before { content:''; width:6px; height:6px; border-radius:50%; background:#34c759; box-shadow:0 0 0 3px color-mix(in srgb, #34c759 14%, transparent); }
.jx-root .jx-block-title { font-size:12px; font-weight:600; color:var(--jx-low); letter-spacing:.01em; }
.jx-root .jx-restored-block { display:grid; gap:8px; min-width:0; }
.jx-root .jx-restored-list { display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:8px; min-width:0; }
.jx-root .jx-restored { display:grid; grid-template-columns:minmax(0, 1fr); justify-items:start; gap:2px; text-align:start; min-height:0; padding:10px 12px; border-radius:12px; background:color-mix(in srgb, var(--jx-ink) 4%, transparent); font-size:12.5px; white-space:normal; overflow-wrap:anywhere; }
.jx-root .jx-restored strong { font-weight:600; color:var(--jx-ink); max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.jx-root .jx-restored small { font-size:11px; color:var(--jx-low); max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.jx-root .jx-restored:hover:not(:disabled) { background:var(--jx-soft); }
.jx-root .jx-source-tools { flex-wrap:wrap; gap:8px; }
.jx-root .jx-path-block { display:grid; gap:8px; min-width:0; }
.jx-root .jx-path-row { gap:8px; min-width:0; }
.jx-root .jx-path-row .jx-input { min-width:0; font-family:var(--jx-mono); font-size:12.5px; }
.jx-root .jx-path-row .jx-btn { flex:none; white-space:nowrap; }
.jx-root .jx-path-hint { font-size:11.5px; }
.jx-root .jx-workspace-status { display:flex; align-items:flex-start; gap:10px; padding:12px 14px; border-radius:14px; background:color-mix(in srgb, var(--jx-ink) 4%, transparent); min-width:0; }
.jx-root .jx-workspace-status[data-empty=false] { background:var(--jx-soft); }
.jx-root .jx-status-dot { width:8px; height:8px; border-radius:50%; margin-top:5px; flex:none; background:var(--jx-low); }
.jx-root .jx-workspace-status[data-empty=false] .jx-status-dot { background:#34c759; box-shadow:0 0 0 4px color-mix(in srgb, #34c759 14%, transparent); }
.jx-root .jx-workspace-text { display:grid; gap:3px; min-width:0; }
.jx-root .jx-workspace-text strong { font-weight:500; font-size:12.5px; line-height:1.55; color:var(--jx-ink); overflow-wrap:anywhere; word-break:break-all; font-family:var(--jx-mono); }
.jx-root .jx-workspace-status[data-empty=true] .jx-workspace-text strong { font-family:var(--jx-font); color:var(--jx-low); }
.jx-root .jx-workspace-text small { font-size:12px; }
.jx-root .jx-setup-link .jx-query-row { gap:8px; }
.jx-root .jx-setup-link .jx-query-row .jx-input { min-width:0; }
.jx-root .jx-projects { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(auto-fill, minmax(250px, 1fr)); gap:10px; min-width:0; }
.jx-root .jx-projects li { min-width:0; display:flex; }
.jx-root .jx-project-row { flex:1; display:grid; grid-template-columns:38px minmax(0, 1fr) auto; align-items:center; gap:12px; width:100%; text-align:start; padding:12px 14px; border:1px solid transparent; border-radius:14px; background:color-mix(in srgb, var(--jx-ink) 4%, transparent); color:var(--jx-ink); min-height:0; transition:background-color .18s ease, box-shadow .18s ease, transform .12s ease; }
.jx-root .jx-project-row:hover:not(:disabled) { background:color-mix(in srgb, var(--jx-ink) 7%, transparent); }
.jx-root .jx-project-row:active:not(:disabled) { transform:scale(.99); }
.jx-root .jx-project-row[data-active=true] { background:var(--jx-soft); box-shadow:inset 0 0 0 1.5px color-mix(in srgb, var(--jx-accent) 45%, transparent); }
.jx-root .jx-project-avatar { display:grid; place-items:center; width:38px; height:38px; border-radius:11px; background:color-mix(in srgb, var(--jx-ink) 6%, transparent); color:var(--jx-low); font-weight:650; font-size:15px; }
.jx-root .jx-project-row[data-active=true] .jx-project-avatar { background:var(--jx-accent); color:#fff; }
.jx-root .jx-project-info { display:grid; gap:2px; min-width:0; }
.jx-root .jx-project-info strong { display:block; font-size:14px; font-weight:600; letter-spacing:-0.01em; color:var(--jx-ink); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.jx-root .jx-project-info small { display:block; font-size:11.5px; color:var(--jx-low); font-variant-numeric:tabular-nums; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.jx-root .jx-project-flag { display:inline-flex; align-items:center; gap:4px; font-size:11.5px; font-weight:600; color:var(--jx-low); white-space:nowrap; }
.jx-root .jx-project-flag[data-active=true] { color:var(--jx-accent-text); }
.jx-root .jx-project-pager { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px 12px; margin-top:2px; }
.jx-root .jx-pager-buttons { display:flex; align-items:center; gap:6px; }
.jx-root .jx-pager-buttons .jx-btn { display:inline-flex; align-items:center; justify-content:center; gap:3px; min-height:32px; padding:5px 10px; font-size:12.5px; border-radius:9px; }
.jx-root .jx-pager-page { min-width:52px; text-align:center; font-size:12px; font-weight:600; color:var(--jx-ink); font-variant-numeric:tabular-nums; }
.jx-root .jx-projects-empty { padding:14px; border-radius:12px; background:color-mix(in srgb, var(--jx-ink) 3%, transparent); font-size:12.5px; text-align:center; }
@container (width < 700px) {
  .jx-root .jx-projects { grid-template-columns:minmax(0, 1fr); }
  .jx-root .jx-restored-list { grid-template-columns:minmax(0, 1fr); }
  .jx-root .jx-path-row { flex-wrap:wrap; }
  .jx-root .jx-path-row .jx-btn { flex:1 1 auto; }
}


.jx-root .jx-rhythm-field { display:grid; gap:6px; min-width:0; }
.jx-root .jx-rhythm-label { font-size:12px; font-weight:500; color:var(--jx-low); }
.jx-root .jx-rhythm-auto { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 10px; padding:9px 12px; border-radius:10px; background:color-mix(in srgb, var(--jx-accent) 7%, var(--jx-surface)); }
.jx-root .jx-rhythm-auto strong { font-size:13px; font-weight:600; color:var(--jx-accent-text); white-space:nowrap; }
.jx-root .jx-rhythm-auto small { font-size:11.5px; line-height:1.55; color:var(--jx-low); }

.jx-root .jx-jobs-version[data-superseded=true] { color: var(--jx-low); background: color-mix(in srgb, var(--jx-ink) 7%, transparent); }
.jx-root .jx-dock { flex-wrap: wrap; row-gap: 8px; }
.jx-root .jx-dock .jx-btn { white-space: nowrap; }
.jx-root .jx-batch-summary { padding-top: 2px; }
/* Shot status badges: colored, high-contrast pills so awaiting-tail-frame shots stay obvious. */
.jx-root .jx-shot-flags [data-status], .jx-root .jx-shot-summary-item { display: inline-flex; align-items: center; gap: 5px; border: 0; border-radius: 999px; padding: 2px 9px; font-size: 11.5px; font-weight: 600; background: color-mix(in srgb, var(--jx-status-tone, var(--jx-low)) 14%, var(--jx-surface)); color: color-mix(in srgb, var(--jx-status-tone, var(--jx-low)) 68%, var(--jx-ink)); }
.jx-root .jx-shot-flags [data-status]::before { background: var(--jx-status-tone, var(--jx-low)); }
.jx-root :is(.jx-shot-flags [data-status], .jx-shot-summary-item)[data-status=ready] { --jx-status-tone: var(--jx-accent); }
.jx-root :is(.jx-shot-flags [data-status], .jx-shot-summary-item)[data-status=done] { --jx-status-tone: #2e9e4f; }
.jx-root :is(.jx-shot-flags [data-status], .jx-shot-summary-item)[data-status=running] { --jx-status-tone: var(--jx-blue); }
.jx-root :is(.jx-shot-flags [data-status], .jx-shot-summary-item)[data-status=tail] { --jx-status-tone: var(--jx-purple); }
.jx-root :is(.jx-shot-flags [data-status], .jx-shot-summary-item):is([data-status=blocked], [data-status=failed]) { --jx-status-tone: var(--jx-red); }
.jx-root :is(.jx-shot-flags [data-status], .jx-shot-summary-item):is([data-status=unknown], [data-status=warning], [data-status=model]) { --jx-status-tone: var(--jx-amber); }
.jx-root .jx-shot-flags [data-status=done] { gap: 2px; }
.jx-root .jx-shot-summary { display: flex; flex-wrap: wrap; gap: 6px; }
.jx-root .jx-shot-summary-item { cursor: pointer; min-height: 24px; padding: 2px 10px; transition: box-shadow .18s ease, background-color .18s ease; }
.jx-root .jx-shot-summary-item:hover { background: color-mix(in srgb, var(--jx-status-tone, var(--jx-low)) 22%, var(--jx-surface)); }
.jx-root .jx-shot-summary-item[aria-pressed=true] { box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--jx-status-tone, var(--jx-low)) 60%, transparent); }
.jx-root .jx-shot-summary-item b { font-weight: 700; font-variant-numeric: tabular-nums; }
.jx-root .jx-shot-help { padding: 8px 11px; border-radius: 10px; background: color-mix(in srgb, var(--jx-accent) 7%, var(--jx-surface)); color: var(--jx-accent-text); font-size: 11.5px; line-height: 1.65; }
.jx-root .jx-shot-cont { display: inline-flex; align-items: center; gap: 3px; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: 600; color: var(--jx-low); background: color-mix(in srgb, var(--jx-ink) 6%, transparent); white-space: nowrap; }
.jx-root .jx-shot-flags { align-items: center; gap: 6px 8px; }

/* Contrast refinements for small colored labels and filled primary buttons. */.jx-root .jx-head-action.jx-show, .jx-root .jx-btn.jx-btn-primary, .jx-root .jx-dock .jx-btn, .jx-root .jx-jobs-line .jx-btn, .jx-root .jx-quote .jx-btn-primary { background: color-mix(in srgb, var(--jx-accent) 84%, #000); }
.jx-root .jx-head-action.jx-show:hover:not(:disabled), .jx-root .jx-btn.jx-btn-primary:hover:not(:disabled), .jx-root .jx-dock .jx-btn:hover:not(:disabled), .jx-root .jx-jobs-line .jx-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--jx-accent) 74%, #000); }
.jx-root .jx-lib-shell .jx-lib-kinds button[aria-pressed=true] { color: var(--jx-ink); }
.jx-root .jx-lib-shell .jx-lib-kinds button[aria-pressed=true] span { color: var(--jx-accent-text); }
.jx-root .jx-lib-shell .jx-lib-target button, .jx-root .jx-lib-shell button.jx-lib-clear { color: var(--jx-accent-text); }
.jx-root .jx-paper b { color: var(--jx-accent-text); }
.jx-root .jx-jobs-list .jx-jobs-groups button { color: var(--jx-ink); }
.jx-root .jx-jobs-list .jx-jobs-groups button svg { color: var(--jx-job-tone); }
.jx-root .jx-jobs-poll span:first-child { color: var(--jx-accent-text); }
.jx-root .jx-jobs-section h4 { color: var(--jx-ink); }
.jx-root .jx-jobs-section h4 svg { color: var(--jx-job-tone); }
.jx-root .jx-jobs-status { color: var(--jx-ink); }
.jx-root .jx-jobs-version { color: var(--jx-low); }
.jx-root .jx-jobs-version[data-earlier=true] { color: var(--jx-ink); }
.jx-root .jx-queue-stats strong { font-variant-numeric: tabular-nums; }
.jx-root .jx-jobs-groups b { font-variant-numeric: tabular-nums; }
.jx-root .jx-jobs-error { color: color-mix(in srgb, var(--jx-red) 58%, var(--dsw-alias-label-primary)); }
.jx-root .jx-jobs-media a { color: var(--jx-accent-text); }
.jx-root .jx-lib-shell .jx-lib-actions .jx-lib-extra, .jx-root .jx-lib-shell .jx-lib-actions .jx-lib-jump { color: var(--jx-accent-text); }
.jx-root .jx-shelf-tags b { color: var(--jx-ink); background: color-mix(in srgb, var(--jx-ink) 6%, transparent); }

/* Motion: only when the user allows it. */
@media (prefers-reduced-motion: no-preference) {
  .jx-root .jx-card, .jx-root .jx-lib-photo, .jx-root .jx-shot-row, .jx-root .jx-cell, .jx-root .jx-jobs-record { transition: background-color .2s ease, box-shadow .2s ease, border-color .2s ease, transform .2s ease; }
  .jx-root .jx-lib-photo:hover { transform: translateY(-2px); }
  .jx-root .jx-nav button[aria-current=page] { transition: background-color .2s ease, box-shadow .2s ease, color .2s ease; }
}
@container (width < 700px) {
  .jx-root .jx-browser[data-expanded=false] :is(.jx-shot-summary, .jx-shot-help) { display: none; }
  .jx-root .jx-section { padding-block: 14px 18px; }
  .jx-root .jx-card { border-radius: 18px; padding: 16px; }
  .jx-root :is(.jx-input, .jx-select, .jx-textarea), .jx-root .jx-browser .jx-select, .jx-root .jx-tools .jx-select, .jx-root .jx-jobs-filters .jx-select, .jx-root .jx-lib-filters .jx-select, .jx-root .jx-shot-pages .jx-select { font-size: 16px; }
}
`;
