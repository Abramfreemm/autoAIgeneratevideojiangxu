// App tokens are local to the two Jiangxu slots. The screening surfaces stay ink-blue in both host themes.
export const STUDIO_CSS = `
.jx-root {
  --jx-ink:var(--dsw-alias-label-primary); --jx-low:var(--dsw-alias-label-secondary);
  --jx-white:var(--dsw-alias-label-on-color); --jx-night:color-mix(in srgb,var(--dsw-alias-chart-messages) 19%,var(--dsw-alias-bg-mask-photo));
  --jx-dark:color-mix(in srgb,var(--dsw-alias-bg-mask-photo) 55%,var(--jx-night));
  --jx-dusk:color-mix(in srgb,var(--dsw-alias-chart-messages) 13%,var(--dsw-alias-hovercard-bg));
  --jx-ocean:color-mix(in srgb,var(--dsw-alias-chart-messages) 54%,var(--dsw-alias-state-success-secondary));
  --jx-mint:color-mix(in oklch,var(--jx-ocean) 73%,var(--jx-white));
  --jx-gold:color-mix(in srgb,var(--dsw-alias-state-warn-secondary) 82%,var(--jx-white));
  --jx-edge:color-mix(in srgb,var(--jx-white) 16%,transparent); --jx-fog:color-mix(in srgb,var(--jx-white) 74%,var(--jx-dusk));
  --jx-accent:color-mix(in srgb,var(--jx-ocean) 53%,var(--jx-ink));
  --jx-blue:color-mix(in srgb,var(--dsw-alias-state-business-primary) 77%,var(--jx-ink));
  --jx-purple:color-mix(in srgb,var(--dsw-alias-state-done-primary) 80%,var(--jx-ink));
  --jx-amber:color-mix(in srgb,var(--dsw-alias-state-warn-label) 64%,var(--jx-ink));
  --jx-red:color-mix(in srgb,var(--dsw-alias-state-error-primary) 78%,var(--jx-ink));
  --jx-surface:var(--dsw-alias-bg-layer-1); --jx-rule:var(--dsw-alias-border-l2);
  --jx-panel:color-mix(in srgb,var(--dsw-alias-chart-messages) 3%,var(--dsw-alias-bg-module-platform));
  --jx-soft:color-mix(in srgb,var(--jx-ocean) 13%,var(--jx-surface));
  --jx-floor:color-mix(in srgb,var(--dsw-alias-chart-messages) 5%,var(--dsw-alias-bg-document-preview));
  --jx-grid:color-mix(in srgb,var(--jx-ocean) 22%,var(--jx-rule));
  --jx-mono:ui-monospace,Consolas,'Microsoft YaHei',monospace;
  --jx-bound:1680px; --jx-pad:16px; --jx-gap:12px; --jx-inset:16px; --jx-control:36px;
  --jx-corner:10px; --jx-heading:44px; --jx-foot:40px; --jx-side:clamp(252px,22cqi,328px);
  --jx-tracks:var(--jx-side) minmax(0,1fr) var(--jx-side);
  --jx-tile-width:clamp(152px,13cqi,196px); --jx-count:1;
  --jx-shadow:0 2px 5px var(--dsw-alias-border-l1),0 8px 24px color-mix(in srgb,var(--dsw-alias-bg-mask-2) 28%,transparent);
  container-type:inline-size; isolation:isolate; min-height:0; min-width:0; width:100%; height:100%; overflow:auto;
  scrollbar-gutter:stable both-edges; overflow-anchor:none;
  overscroll-behavior:contain;scroll-padding-block:10px 65px;overflow-wrap:anywhere;
  background:var(--jx-floor);color:var(--jx-ink);font:13px/1.55 system-ui,-apple-system,'Microsoft YaHei UI',sans-serif;
  font-variant-numeric:tabular-nums; text-align:start; letter-spacing:0;
}
.jx-root.jx-main {flex:1;}
.jx-root,.jx-root *,.jx-root *::before,.jx-root *::after {box-sizing:border-box;}
.jx-root [hidden] {display:none!important;}
.jx-root :is(h2,h3,h4,p,pre,ul,ol,figure) {margin:0;}
.jx-root button,.jx-root input,.jx-root textarea,.jx-root select {font-family:inherit;}
.jx-root button {cursor:pointer;}
.jx-root button:disabled,.jx-root input:disabled,.jx-root select:disabled {opacity:.5;cursor:not-allowed;}
.jx-root summary {cursor:pointer;}
.jx-root :is(button,textarea,select,input,summary,[tabindex]):focus-visible {outline:2px solid var(--jx-blue);outline-offset:2px;}
.jx-root svg {flex:none;}
.jx-root input[type=checkbox] {accent-color:var(--jx-accent);width:16px;height:16px;flex:none;margin:0;}
.jx-root input[type=file] {max-width:100%;}
.jx-root .jx-card {display:flex;flex-direction:column;gap:var(--jx-gap);padding:var(--jx-inset);min-width:0;min-height:0;border-radius:var(--jx-corner);background:var(--jx-surface);border:1px solid var(--jx-rule);box-shadow:var(--jx-shadow);}
.jx-root .jx-card>* {min-width:0;}
.jx-row {display:flex;gap:8px;align-items:center;flex-wrap:wrap;min-width:0;}
.jx-row>* {max-width:100%;}
.jx-between {justify-content:space-between;}
.jx-grow {flex:1;min-width:min(110px,100%);}
.jx-muted {color:var(--jx-low);font-size:12px;line-height:1.6;}
.jx-warn {color:var(--jx-amber);font-size:12px;line-height:1.65;}
.jx-ok {color:var(--jx-accent);}
.jx-root .jx-btn,.jx-root .jx-chip {display:inline-flex;gap:6px;align-items:center;justify-content:center;min-height:var(--jx-control);max-width:100%;padding:7px 13px;border:1px solid var(--jx-rule);border-radius:7px;font-size:13px;font-weight:560;line-height:1.35;color:var(--jx-ink);background:var(--jx-surface);}
.jx-root .jx-chip {border-radius:6px;min-height:28px;padding:4px 9px;font-size:12px;}
.jx-root :is(.jx-btn,.jx-chip):not(:disabled):hover,.jx-root .jx-chip[data-active=true] {color:var(--jx-accent);background:var(--jx-soft);border-color:var(--jx-ocean);}
.jx-root .jx-btn.jx-btn-primary {color:var(--jx-white);border-color:transparent;background:color-mix(in srgb,var(--jx-ocean) 46%,var(--jx-dark));box-shadow:0 2px 4px var(--dsw-alias-border-l1);}
.jx-root .jx-btn.jx-btn-primary:hover:not(:disabled) {background:color-mix(in srgb,var(--jx-ocean) 55%,var(--jx-dark));color:var(--jx-white);}
.jx-root .jx-input,.jx-root .jx-select,.jx-root .jx-textarea {min-width:0;max-width:100%;width:100%;min-height:var(--jx-control);font:inherit;line-height:1.4;color:var(--jx-ink);background:var(--jx-panel);border:1px solid var(--jx-rule);border-radius:7px;padding:8px 10px;}
.jx-root .jx-input::placeholder,.jx-root .jx-textarea::placeholder {color:var(--jx-low);opacity:.84;}
.jx-root :is(.jx-select,.jx-input,.jx-textarea):focus-visible {border-color:var(--jx-ocean);outline:3px solid color-mix(in srgb,var(--jx-ocean) 22%,transparent);outline-offset:0;}
.jx-root .jx-textarea {resize:vertical;line-height:1.9;font-size:14px;min-height:114px;padding:12px 16px;}
.jx-root .jx-label {display:flex;gap:8px;align-items:center;min-height:28px;font-size:16px;font-weight:650;line-height:1.4;margin:0;}
.jx-root .jx-label svg {color:var(--jx-accent);}
.jx-root .jx-badge {display:inline-flex;font-size:11px;font-weight:560;align-items:center;gap:6px;padding:2px 8px;color:var(--jx-low);background:var(--jx-panel);border:1px solid var(--jx-rule);border-radius:12px;}
.jx-root .jx-pre {white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:12px;background:var(--jx-panel);border-radius:8px;font-size:12px;line-height:1.7;max-height:42vh;overflow:auto;}
.jx-root .jx-upload,.jx-root details.jx-card {display:block;}
.jx-root :is(.jx-upload,.jx-advanced,.jx-edit,.jx-reports,.jx-plate)[open]>*+* {margin-top:12px;}
.jx-root .jx-restored {text-align:left;}
.jx-root .jx-receipt {padding:10px 0;border-top:1px solid var(--jx-rule);}
.jx-root .jx-receipt a,.jx-root .jx-blue-text {color:var(--jx-blue);}
.jx-root .jx-selected-list .jx-badge {margin:4px 5px 0 0;}
.jx-root .jx-note,.jx-root .jx-loading {padding:11px 14px;border:1px solid var(--jx-grid);background:var(--jx-soft);border-radius:8px;color:var(--jx-accent);font-size:13px;}
.jx-root .jx-note.jx-warn {color:var(--jx-amber);border-color:color-mix(in srgb,var(--jx-gold) 50%,var(--jx-rule));background:color-mix(in srgb,var(--jx-gold) 12%,var(--jx-surface));}
.jx-root>.jx-note,.jx-root>.jx-empty {width:calc(min(100%,var(--jx-bound)) - 2 * var(--jx-pad));margin:var(--jx-gap) auto 0;}
.jx-root>.jx-loading {position:sticky;top:8px;z-index:9;display:grid;justify-items:center;height:0;padding:0;margin:0;background:transparent;border:none;pointer-events:none;}
.jx-loading span {border-radius:8px;padding:8px 14px;background:var(--jx-night);color:var(--jx-white);box-shadow:var(--jx-shadow);}
.jx-root>.jx-note[role=alert] {position:sticky;top:4px;z-index:8;color:var(--jx-red);background:var(--jx-surface);border-color:currentColor;box-shadow:var(--jx-shadow);}
.jx-root .jx-empty {align-items:center;justify-content:center;min-height:200px;text-align:center;}
.jx-root .jx-advanced {padding:11px 12px;border-radius:8px;background:var(--jx-panel);color:var(--jx-low);}
.jx-root .jx-advanced .jx-input,.jx-root .jx-advanced .jx-select {background:var(--jx-surface);}
.jx-root .jx-progress {padding:10px;background:var(--jx-soft);color:var(--jx-accent);border-radius:7px;}
.jx-root .jx-first,.jx-root.jx-first {display:grid;place-items:center;}
.jx-loading-art {display:grid;justify-items:center;gap:12px;border-radius:16px;padding:32px 50px;background:var(--jx-night);color:var(--jx-white);}
.jx-loading-art strong {font:700 12px var(--jx-mono);letter-spacing:.18em;}
@media (prefers-reduced-motion:no-preference){.jx-root :is(.jx-btn,.jx-chip,.jx-head-action,.jx-nav button,.jx-cell,.jx-steppers button,.jx-swap,.jx-thumb) {transition:background-color .15s ease,border-color .15s ease,color .15s ease,box-shadow .15s ease;}}
@container (width < 700px) {
  .jx-root > :where(.jx-mast,.jx-section,.jx-note,.jx-empty) {--jx-pad:10px;--jx-inset:12px;--jx-gap:10px;}
  .jx-root .jx-btn {font-size:12px;padding:6px 10px;}
}
`;
