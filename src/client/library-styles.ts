// Both panels inherit the studio palette and respond to the host pane, not the viewport.
export const LIBRARY_CSS = `
.jx-root :is(.jx-lib-shell,.jx-jobs-shell) {min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;}
.jx-root :is(.jx-lib-shell,.jx-jobs-shell) :is(button,a) {min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere;}
.jx-root :is(.jx-lib-shell,.jx-jobs-shell) button:where(:not(.jx-btn,.jx-thumb)) {font:inherit;line-height:1.35;border:1px solid transparent;border-radius:7px;color:inherit;background:transparent;}
.jx-root :is(.jx-lib-shell,.jx-jobs-shell) button:where(:not(.jx-thumb)),.jx-jobs-media a {display:inline-flex;align-items:center;justify-content:center;gap:6px;}
.jx-lib-search,.jx-jobs-search {display:block;position:relative;min-width:0;}
.jx-root :is(.jx-lib-search,.jx-jobs-search)>.jx-input {padding-inline-start:34px;}
.jx-root :is(.jx-lib-search,.jx-jobs-search)>svg {position:absolute;top:50%;left:11px;transform:translateY(-50%);pointer-events:none;color:var(--jx-low);}
.jx-lib-blank,.jx-jobs-blank {display:grid;justify-items:center;align-content:center;text-align:center;gap:10px;padding:22px;min-height:148px;border:1px dashed var(--jx-rule);border-radius:10px;color:var(--jx-low);background:var(--jx-panel);}
.jx-lib-blank svg {color:var(--jx-accent);}

/* Image library: compact controls above the contact sheet, with a bin rail on wide panels. */
.jx-lib-heading,.jx-lib-resultbar,.jx-lib-pager,.jx-lib-tip,.jx-lib-meta,.jx-lib-meta span,.jx-lib-target,.jx-lib-issue,.jx-lib-actions,.jx-lib-in-use {display:flex;align-items:center;gap:7px;min-width:0;}
.jx-lib-heading {min-height:var(--jx-control);list-style:none;flex-wrap:wrap;gap:6px 10px;line-height:1.35;color:var(--jx-low);font-size:12px;}
.jx-lib-heading::-webkit-details-marker {display:none;}
.jx-lib-heading strong {color:var(--jx-ink);font-size:17px;letter-spacing:.01em;}
.jx-lib-heading b {color:var(--jx-accent);background:var(--jx-soft);padding:3px 7px;border-radius:6px;font-size:13px;}
.jx-lib-mark {display:grid;place-items:center;width:32px;height:32px;border-radius:8px;background:var(--jx-night);color:var(--jx-mint);}
.jx-lib-heading>svg {margin-inline-start:auto;}
.jx-lib-shell:not([open]) .jx-lib-heading>svg {transform:rotate(-90deg);}
.jx-lib-overview {color:var(--jx-amber);}
.jx-lib-layout,.jx-lib-side,.jx-lib-kinds,.jx-lib-tabs,.jx-lib-tools,.jx-lib-filters,.jx-lib-results,.jx-lib-grid {display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:10px;}
.jx-lib-layout {margin-top:var(--jx-gap);border-top:1px solid var(--jx-rule);padding-top:var(--jx-gap);align-items:start;}
.jx-lib-tabs {grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;padding:4px;border-radius:9px;background:var(--jx-panel);}
.jx-lib-kinds {grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;}
.jx-lib-side,.jx-lib-tools,.jx-lib-target,.jx-lib-results,.jx-lib-guidance {min-width:0;}
.jx-lib-side,.jx-lib-photo {--jx-lib-tone:var(--jx-accent);}
.jx-lib-shell [data-kind=character] {--jx-lib-tone:var(--jx-purple);}
.jx-lib-shell [data-kind=scene] {--jx-lib-tone:var(--jx-blue);}
.jx-lib-shell [data-kind=item] {--jx-lib-tone:var(--jx-amber);}
.jx-lib-tabs [data-tab=missing][data-issues=true] {--jx-lib-tone:var(--jx-amber);}
.jx-lib-tabs [data-tab=conflicts][data-issues=true] {--jx-lib-tone:var(--jx-red);}
.jx-root .jx-lib-shell :is(.jx-lib-tabs,.jx-lib-kinds,.jx-lib-sources) button {min-height:var(--jx-control);padding:6px;font-size:12px;font-weight:590;color:var(--jx-ink);}
.jx-root .jx-lib-shell :is(.jx-lib-tabs,.jx-lib-kinds) button {gap:7px;}
.jx-lib-tabs svg,.jx-lib-tabs b,.jx-lib-kinds b {color:var(--jx-lib-tone);}
.jx-lib-tabs b,.jx-lib-kinds b,.jx-lib-sources b {font-size:12px;font-weight:670;}
.jx-lib-kinds span {display:grid;place-items:center;width:31px;height:31px;border-radius:8px;background:color-mix(in srgb,var(--jx-lib-tone) 11%,var(--jx-surface));color:var(--jx-lib-tone);}
.jx-root .jx-lib-shell .jx-lib-kinds button {border-color:var(--jx-rule);}
.jx-root .jx-lib-shell .jx-lib-kinds button:is(:hover,[aria-pressed=true]) {border-color:color-mix(in srgb,var(--jx-lib-tone) 50%,var(--jx-rule));background:color-mix(in srgb,var(--jx-lib-tone) 7%,var(--jx-surface));}
.jx-root .jx-lib-shell .jx-lib-kinds button[aria-pressed=true] {color:var(--jx-lib-tone);font-weight:700;box-shadow:inset 0 -2px var(--jx-lib-tone);}
 .jx-root .jx-lib-shell .jx-lib-tabs button:is(:hover,[aria-pressed=true]),.jx-root .jx-lib-shell .jx-lib-sources button:is(:hover,[aria-checked=true]) {background:var(--jx-surface);border-color:var(--jx-rule);color:var(--jx-lib-tone,var(--jx-accent));box-shadow:0 1px 3px color-mix(in srgb,var(--jx-night) 8%,transparent);}
 .jx-root .jx-lib-shell .jx-lib-tabs button[aria-pressed=true],.jx-root .jx-lib-shell .jx-lib-sources button[aria-checked=true] {font-weight:700;box-shadow:inset 0 -2px currentColor;}
.jx-lib-tools {display:flex;gap:8px;align-items:center;flex-wrap:wrap;}
.jx-lib-tools .jx-lib-search {flex:1 1 215px;}
.jx-lib-filters {flex:1 1 214px;grid-template-columns:repeat(auto-fit,minmax(min(100%,100px),1fr));gap:6px;}
.jx-lib-sources {display:flex;align-items:stretch;min-width:0;gap:2px;padding:3px;border-radius:9px;background:var(--jx-panel);}
.jx-root .jx-lib-shell .jx-lib-sources button {flex:1 1 auto;min-height:32px;gap:5px;padding:4px 8px;}
.jx-lib-sources b {font-size:11px;color:var(--jx-low);}
.jx-root .jx-lib-shell button.jx-lib-clear {color:var(--jx-accent);min-height:32px;font-size:12px;font-weight:600;padding:4px 6px;}
.jx-root .jx-lib-shell button.jx-lib-clear:hover,.jx-root .jx-lib-shell .jx-lib-jump:hover:not(:disabled) {background:var(--jx-soft);}
.jx-lib-target,.jx-lib-guidance {gap:5px 12px;padding:7px 10px;border-radius:8px;font-size:12px;color:var(--jx-low);background:var(--jx-panel);flex-wrap:wrap;}
.jx-root .jx-lib-shell .jx-lib-target button {min-height:28px;padding:4px 7px;color:var(--jx-accent);background:var(--jx-soft);font-weight:570;}
.jx-root .jx-lib-shell .jx-lib-target button:hover:not(:disabled) {border-color:currentColor;}
.jx-lib-target>span {flex:1 1 245px;}
.jx-lib-results {scroll-margin-top:10px;}
.jx-lib-resultbar {gap:6px 14px;flex-wrap:wrap;min-height:28px;color:var(--jx-low);font-size:12px;}
.jx-lib-resultbar b {color:var(--jx-ink);}
.jx-lib-pager {gap:8px;justify-content:center;color:var(--jx-low);font-size:12px;}
.jx-lib-resultbar .jx-lib-pager {margin-inline-start:auto;}
.jx-root .jx-lib-pager .jx-btn {padding:5px;min-height:30px;width:30px;}
.jx-lib-grid {grid-template-columns:repeat(auto-fill,minmax(min(100%,207px),1fr));gap:var(--jx-gap);align-items:stretch;}
.jx-lib-photo {min-width:0;display:flex;flex-direction:column;background:var(--jx-surface);border:1px solid var(--jx-rule);border-radius:var(--jx-corner);}
.jx-lib-photo[data-current=true] {border-color:color-mix(in srgb,var(--jx-accent) 58%,var(--jx-rule));}
.jx-lib-photo:is(:hover,:focus-within) {border-color:var(--jx-accent);box-shadow:0 4px 15px color-mix(in srgb,var(--jx-night) 12%,transparent);}
.jx-lib-frame {position:relative;isolation:isolate;width:100%;aspect-ratio:16/10;border-radius:calc(var(--jx-corner) - 1px) calc(var(--jx-corner) - 1px) 0 0;background:radial-gradient(ellipse at center,color-mix(in srgb,var(--jx-night) 85%,var(--jx-mint)),var(--jx-night) 84%);}
.jx-root .jx-lib-frame .jx-lib-thumb {position:absolute;inset:0;width:100%;height:100%;border:0;border-radius:inherit;background:transparent;color:var(--jx-mint);}
.jx-root .jx-lib-frame .jx-lib-thumb img {display:block;object-fit:contain;width:100%;height:100%;}
.jx-root .jx-lib-frame .jx-lib-thumb:focus-visible {outline:2px solid var(--jx-mint);outline-offset:-3px;}
.jx-lib-frame .jx-thumb-wait {border-color:color-mix(in srgb,var(--jx-mint) 26%,transparent);border-top-color:var(--jx-mint);}
.jx-lib-frame .jx-thumb-retry {color:var(--jx-gold);font-size:26px;}
.jx-lib-origin,.jx-lib-zoom {position:absolute;pointer-events:none;display:inline-flex;gap:4px;align-items:center;border:1px solid color-mix(in srgb,var(--jx-white) 16%,transparent);border-radius:6px;background:color-mix(in srgb,var(--jx-night) 90%,transparent);color:var(--jx-white);}
.jx-lib-origin {top:8px;left:8px;padding:3px 7px;font-size:11px;font-weight:600;line-height:1.3;}
.jx-lib-origin svg {color:var(--jx-mint);}
.jx-lib-origin[data-source=cloud] svg {color:var(--jx-gold);}
.jx-lib-zoom {bottom:8px;right:8px;padding:6px;opacity:0;}
.jx-lib-frame:is(:hover,:focus-within) .jx-lib-zoom {opacity:1;}
.jx-lib-frame:has(.jx-thumb-retry) .jx-lib-zoom {display:none;}
.jx-lib-caption {min-width:0;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(2.84em,auto) auto;gap:4px;padding:12px;font-size:14px;align-items:start;}
.jx-lib-meta {justify-content:space-between;flex-wrap:nowrap;min-height:18px;gap:4px;color:var(--jx-low);font-size:11px;}
.jx-lib-meta span:first-child {gap:4px;color:var(--jx-lib-tone);font-weight:640;}
.jx-lib-caption>strong {font-size:14px;line-height:1.42;font-weight:650;min-width:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.jx-lib-path {display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-size:11px;color:var(--jx-low);}
.jx-lib-actions {margin-top:auto;min-height:48px;flex-wrap:wrap;justify-content:space-between;padding:8px;gap:4px;border-top:1px solid var(--jx-rule);}
.jx-lib-actions:empty {display:none;}
@supports (grid-template-rows:subgrid) {
  .jx-root .jx-lib-grid .jx-lib-photo {display:grid;grid-row:span 3;grid-template-rows:subgrid;grid-template-columns:minmax(0,1fr);row-gap:0;align-items:stretch;}
  .jx-lib-photo .jx-lib-actions {margin-top:0;}
  .jx-lib-photo .jx-lib-caption {align-content:start;}
  .jx-lib-photo .jx-lib-frame {align-self:start;}
}
.jx-root .jx-lib-shell .jx-lib-jump {gap:4px;color:var(--jx-blue);font-weight:560;font-size:12px;padding:5px 3px;min-height:30px;}
.jx-root .jx-lib-shell .jx-lib-jump[data-current=true] {color:var(--jx-accent);}
.jx-lib-in-use,.jx-root .jx-lib-shell .jx-lib-extra {font-size:12px;font-weight:590;color:var(--jx-accent);min-height:30px;padding:5px 7px;gap:4px;}
.jx-lib-actions :is(.jx-lib-in-use,.jx-lib-extra) {margin-inline-start:auto;}
.jx-root .jx-lib-shell .jx-lib-extra {background:var(--jx-soft);border-color:transparent;}
.jx-root .jx-lib-shell .jx-lib-extra[data-action=remove] {color:var(--jx-red);background:color-mix(in srgb,currentColor 7%,var(--jx-surface));}
.jx-root .jx-lib-shell .jx-lib-extra:hover:not(:disabled) {border-color:currentColor;}
.jx-lib-issue {border:1px solid var(--jx-rule);border-radius:9px;gap:6px 12px;padding:10px 12px;flex-wrap:wrap;}
.jx-lib-issue>div {flex:1 1 175px;}
.jx-lib-issue svg:first-child,.jx-lib-issue strong {color:var(--jx-amber);}
.jx-lib-issue[data-skipped=true] :is(strong,svg) {color:var(--jx-low);}

/* Receipts: separate status checks, explicit file actions and historic records. */
.jx-jobs-shell,.jx-jobs-tools,.jx-jobs-compare,.jx-jobs-record {display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:12px;}
.jx-jobs-shell>*,.jx-jobs-compare>*,.jx-jobs-record>* {min-width:0;}
.jx-jobs-line,.jx-jobs-line strong,.jx-jobs-line label,.jx-jobs-poll,.jx-jobs-alert,.jx-jobs-filters,.jx-jobs-caption,.jx-jobs-id,.jx-jobs-media,.jx-jobs-location,.jx-jobs-section h4,.jx-jobs-version {display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0;}
.jx-jobs-bar {padding:var(--jx-inset);border-radius:var(--jx-corner);background:linear-gradient(105deg,var(--jx-night) 30%,color-mix(in srgb,var(--jx-night) 89%,var(--jx-mint)));color:var(--jx-white);}
.jx-jobs-line {gap:10px 16px;}
.jx-jobs-line strong {margin-inline-end:auto;font-size:17px;}
.jx-jobs-line strong svg,.jx-jobs-line b {color:var(--jx-mint);}
.jx-jobs-line label {font-size:12px;cursor:pointer;}
.jx-root .jx-jobs-line input[type=checkbox] {accent-color:var(--jx-mint);}
.jx-root .jx-jobs-line .jx-btn {background:var(--jx-gold);border-color:transparent;color:var(--jx-night);font-weight:670;}
.jx-root .jx-jobs-line .jx-btn:hover:not(:disabled) {color:var(--jx-night);background:color-mix(in srgb,var(--jx-gold) 80%,var(--jx-white));border-color:transparent;}
.jx-root .jx-jobs-bar :is(button,input):focus-visible {outline-color:var(--jx-mint);}
.jx-jobs-poll {font-size:12px;gap:4px 16px;margin-top:8px;color:color-mix(in srgb,var(--jx-white) 78%,var(--jx-night));}
.jx-jobs-poll span:first-child {color:var(--jx-mint);}
.jx-jobs-tools {grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:var(--jx-gap);align-items:stretch;}
.jx-jobs-tools>div {min-width:0;display:grid;align-content:start;justify-items:start;padding:var(--jx-inset);border:1px solid var(--jx-rule);border-radius:var(--jx-corner);background:var(--jx-surface);}
.jx-jobs-tools span {display:block;color:var(--jx-low);margin-top:6px;font-size:12px;}
.jx-jobs-tools span b {color:var(--jx-ink);font-weight:560;}
.jx-root .jx-jobs-downloads .jx-btn {color:var(--jx-accent);background:var(--jx-soft);}
.jx-root .jx-jobs-tail .jx-btn,.jx-jobs-alert,.jx-jobs-tools .jx-jobs-tail span {color:var(--jx-amber);}
.jx-root .jx-jobs-tail .jx-btn,.jx-jobs-alert {border-color:color-mix(in srgb,var(--jx-amber) 30%,var(--jx-rule));background:color-mix(in srgb,var(--jx-amber) 8%,var(--jx-surface));}
.jx-root .jx-jobs-tools .jx-btn:hover:not(:disabled) {border-color:currentColor;}
.jx-jobs-alert,.jx-jobs-report {border-radius:9px;padding:10px 14px;font-size:12px;}
.jx-jobs-alert {border-width:1px;border-style:solid;}
.jx-jobs-alert details {flex-basis:100%;min-width:0;}
.jx-jobs-alert details>div {margin-top:4px;}
.jx-jobs-report {background:var(--jx-soft);color:var(--jx-accent);}
.jx-jobs-filters {gap:8px;}
.jx-jobs-filters label {flex:1 1 250px;}
.jx-root .jx-jobs-filters .jx-select {flex:1 1 140px;max-width:220px;}
.jx-jobs-groups {display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;}
.jx-jobs-list [data-group=all] {--jx-job-tone:var(--jx-ink);}
.jx-jobs-list [data-group=active] {--jx-job-tone:var(--jx-blue);}
.jx-jobs-list [data-group=unknown] {--jx-job-tone:var(--jx-amber);}
.jx-jobs-list [data-group=failed] {--jx-job-tone:var(--jx-red);}
.jx-jobs-list [data-group=done] {--jx-job-tone:var(--jx-accent);}
.jx-root .jx-jobs-list .jx-jobs-groups button {padding:9px 11px;gap:7px;color:var(--jx-job-tone);text-align:start;font-size:13px;font-weight:610;border-color:var(--jx-rule);}
.jx-root .jx-jobs-list .jx-jobs-groups button:is(:hover,[aria-pressed=true]) {background:color-mix(in srgb,currentColor 8%,var(--jx-surface));border-color:color-mix(in srgb,currentColor 48%,var(--jx-rule));}
.jx-root .jx-jobs-list .jx-jobs-groups button[aria-pressed=true] {box-shadow:inset 0 -2px currentColor;}
.jx-jobs-groups b {margin-inline-start:auto;font-size:17px;}
.jx-jobs-caption {justify-content:space-between;font-size:12px;color:var(--jx-low);}
.jx-jobs-caption span+span {color:var(--jx-amber);}
.jx-jobs-section h4 {padding:8px 11px;border-radius:7px;color:var(--jx-job-tone);font-size:13px;font-weight:670;background:color-mix(in srgb,currentColor 8%,var(--jx-surface));}
.jx-jobs-section h4 span {font-size:12px;}
.jx-jobs-record {gap:8px var(--jx-gap);padding:12px;align-items:center;}
.jx-jobs-record+.jx-jobs-record {border-top:1px solid var(--jx-rule);}
.jx-jobs-record:is(:hover,:focus-within) {background:var(--jx-panel);}
.jx-jobs-id {gap:6px 9px;}
.jx-jobs-id strong {font-size:15px;font-weight:690;}
.jx-jobs-status {font-size:12px;font-weight:630;color:var(--jx-job-tone);}
.jx-jobs-version {font-size:11px;gap:4px;padding:2px 7px;border-radius:5px;color:var(--jx-low);background:var(--jx-panel);}
.jx-jobs-version[data-earlier=true] {color:var(--jx-purple);background:color-mix(in srgb,currentColor 10%,var(--jx-surface));}
.jx-jobs-info {font-size:12px;}
.jx-jobs-info span,.jx-jobs-location {font-size:12px;color:var(--jx-low);}
.jx-jobs-media a {font-size:13px;font-weight:600;color:var(--jx-accent);background:var(--jx-soft);text-decoration:none;min-height:34px;border:1px solid transparent;border-radius:7px;padding:5px 11px;}
.jx-jobs-media a:hover {border-color:currentColor;}
.jx-jobs-media a:focus-visible {outline:2px solid var(--jx-blue);outline-offset:2px;}
.jx-jobs-location,.jx-jobs-history,.jx-jobs-error {grid-column:1/-1;font-size:12px;}
.jx-jobs-location {align-items:baseline;flex-wrap:nowrap;gap:5px;}
.jx-jobs-location svg {align-self:flex-start;margin-top:2px;}
.jx-jobs-error {color:var(--jx-red);}
.jx-jobs-history {border-inline-start:2px solid var(--jx-purple);padding-inline-start:9px;color:var(--jx-low);}
.jx-jobs-history summary {color:var(--jx-purple);font-weight:600;}
.jx-jobs-compare {margin:8px 0;gap:10px;}
.jx-root .jx-jobs-compare pre {background:var(--jx-panel);border:1px solid var(--jx-rule);border-radius:7px;max-height:250px;overflow:auto;margin-top:4px;padding:10px;overscroll-behavior:contain;color:var(--jx-ink);white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.7;}

@container (min-width:940px) {
  .jx-lib-layout {grid-template-columns:clamp(164px,14cqi,208px) minmax(0,1fr);column-gap:var(--jx-inset);}
  .jx-lib-tools {display:grid;grid-template-columns:max-content minmax(0,1fr) clamp(200px,21cqi,320px);gap:var(--jx-gap);align-items:center;}
  .jx-lib-tools .jx-lib-filters {grid-template-columns:repeat(auto-fit,minmax(min(90px,100%),1fr));}
  .jx-lib-sources {min-height:var(--jx-control);align-items:center;}
  .jx-lib-tools .jx-lib-sources button {min-height:30px;}
  .jx-lib-side {grid-row:1/span 3;grid-column:1;position:sticky;top:12px;gap:14px;}
  .jx-lib-layout[data-browse=false] .jx-lib-side {grid-row:1/span 2;}
  .jx-lib-layout>.jx-lib-tools,.jx-lib-layout>.jx-lib-target,.jx-lib-layout>.jx-lib-results,.jx-lib-layout>.jx-lib-guidance {grid-column:2;}
  .jx-lib-kinds,.jx-lib-tabs {grid-template-columns:minmax(0,1fr);}
  .jx-root .jx-lib-shell :is(.jx-lib-kinds,.jx-lib-tabs) button {justify-content:flex-start;font-size:13px;gap:9px;padding:8px 11px;}
  .jx-lib-kinds b,.jx-lib-tabs b {margin-inline-start:auto;font-size:14px;}
  .jx-root .jx-lib-shell .jx-lib-kinds button[aria-pressed=true] {box-shadow:inset 3px 0 var(--jx-lib-tone);}
  .jx-lib-filters {flex:0 1 245px;}
}
@container (min-width:765px) {
  .jx-jobs-record {grid-template-columns:minmax(0,1fr) minmax(0,1.05fr) 200px;}
  .jx-jobs-media {justify-content:flex-end;}
  .jx-jobs-id {display:grid;grid-template-columns:minmax(58px,.85fr) minmax(66px,1fr) auto;}
  .jx-jobs-version {justify-self:start;}
  .jx-jobs-id strong {font-family:var(--jx-mono);}
  .jx-jobs-compare {grid-template-columns:repeat(2,minmax(0,1fr));}
}
@container (max-width:899px) {
  .jx-root .jx-jobs-list .jx-jobs-groups button {font-size:12px;padding:8px;gap:5px;}
  .jx-jobs-groups b {font-size:14px;}
}
@container (max-width:760px) {
  .jx-lib-tabs,.jx-lib-kinds {gap:4px;}
  .jx-root .jx-lib-shell .jx-lib-kinds button {flex-direction:column;gap:3px;padding:6px 2px;font-size:11px;}
  .jx-lib-kinds span {height:25px;width:25px;}
  .jx-lib-grid {grid-template-columns:repeat(auto-fill,minmax(min(100%,168px),1fr));}
  .jx-jobs-groups {grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}
  .jx-jobs-groups button:first-child {grid-column:1/-1;}
  .jx-jobs-record {padding:12px 5px;}
}
@container (max-width:520px) {
  .jx-lib-layout,.jx-lib-side {gap:8px;}
  .jx-lib-layout {margin-top:9px;padding-top:9px;}
  .jx-lib-heading {gap:5px 7px;}
  .jx-lib-heading strong {font-size:15px;}
  .jx-lib-heading b,.jx-lib-heading>span {font-size:11px;}
  .jx-lib-mark {height:26px;width:26px;}
  .jx-lib-tabs {gap:1px;padding:2px;}
  .jx-root .jx-lib-shell .jx-lib-tabs button,.jx-root .jx-lib-shell .jx-lib-sources button {gap:4px;min-height:31px;font-size:11px;padding:4px 3px;}
  .jx-lib-tabs button>svg {display:none;}
  .jx-lib-sources,.jx-lib-tools .jx-lib-search {flex:1 1 100%;}
  .jx-lib-tools {gap:5px;}
  .jx-lib-filters {flex:1 1 100%;gap:5px;}
  .jx-root .jx-lib-filters .jx-select {padding:6px;font-size:12px;}
  .jx-root .jx-lib-shell button.jx-lib-clear {padding-inline:2px;font-size:11px;}
  .jx-root :is(.jx-lib-search,.jx-jobs-search)>.jx-input {font-size:12px;}
  .jx-lib-target {padding:6px 8px;gap:4px;font-size:11px;}
  .jx-lib-grid {grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;}
  .jx-lib-origin {font-size:10px;top:5px;left:5px;gap:3px;padding:2px 5px;}
  .jx-lib-caption {padding:8px;gap:4px;font-size:13px;}
  .jx-lib-caption>strong {font-size:13px;}
  .jx-lib-actions {padding:5px;justify-content:center;}
  .jx-root .jx-lib-actions :is(.jx-lib-extra,.jx-lib-jump),.jx-lib-in-use {flex:1 1 100%;justify-content:center;font-size:11px;}
  .jx-lib-resultbar {gap:6px;}
  .jx-lib-resultbar .jx-lib-tip {order:3;flex-basis:100%;font-size:11px;}
  .jx-lib-issue {padding:9px;gap:5px;}
  .jx-jobs-shell {gap:9px;}
  .jx-jobs-line {gap:8px 10px;}
  .jx-jobs-line strong {flex-basis:100%;font-size:16px;}
  .jx-jobs-line label {margin-inline-end:auto;font-size:11px;}
  .jx-jobs-filters .jx-jobs-search {flex-basis:100%;}
  .jx-root .jx-jobs-filters .jx-select {flex-basis:120px;font-size:12px;padding-inline:5px;}
  .jx-jobs-tools>div {padding:10px 12px;}
  .jx-jobs-poll,.jx-jobs-tools span {font-size:11px;}
}
@container (max-width:370px) {
  .jx-root .jx-lib-grid {grid-template-columns:minmax(0,1fr);}
  .jx-root .jx-lib-shell .jx-lib-sources button {padding-inline:2px;gap:3px;}
  .jx-root .jx-lib-sources svg {display:none;}
  .jx-root .jx-lib-layout {grid-template-columns:minmax(0,1fr);}
  .jx-root .jx-lib-actions :is(.jx-lib-extra,.jx-lib-jump),.jx-lib-in-use {flex:0 1 auto;}
}
@container (max-width:395px) {
  .jx-root .jx-lib-shell .jx-lib-kinds button {font-size:10px;}
  .jx-lib-meta span:first-child svg,.jx-jobs-groups button:not(:first-child)>svg {display:none;}
  .jx-root .jx-jobs-list .jx-jobs-groups button {font-size:11px;padding-inline:5px;}
  .jx-root .jx-lib-shell .jx-lib-actions :is(.jx-lib-extra,.jx-lib-jump) {gap:2px;padding-inline:1px;font-size:11px;}
}
`;
