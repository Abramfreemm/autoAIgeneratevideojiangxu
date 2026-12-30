export const DIRECTOR_CSS = `
/* One continuous director's console: chrome, desk, monitor, rushes, script. */
.jx-root .jx-mast {background:var(--jx-surface);border-bottom:1px solid var(--jx-rule);}
.jx-start,.jx-monitor,.jx-cutlist {background:var(--jx-night);color:var(--jx-white);}
.jx-mast-band {background:linear-gradient(108deg,var(--jx-night) 25%,var(--jx-dusk) 100%);color:var(--jx-white);}
.jx-headline,.jx-navbar,.jx-root .jx-section {box-sizing:border-box;max-width:var(--jx-bound);width:100%;margin-inline:auto;padding-inline:var(--jx-pad);}
.jx-headline,.jx-slate {display:grid;grid-template-columns:var(--jx-tracks);align-items:center;gap:var(--jx-gap);}
.jx-headline {padding-block:12px;min-height:68px;}
.jx-brand-group,.jx-shot-actions {display:flex;align-items:center;min-width:0;gap:12px;}
.jx-headtools,.jx-shot-actions {justify-self:end;justify-content:flex-end;}
.jx-project,.jx-slate-name {text-align:center;min-width:0;}
.jx-project>div,.jx-slate-name h3 {justify-content:center;}
.jx-slate-name h3>span {display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.jx-signature,.jx-headtools,.jx-head-action,.jx-net,.jx-project>div,.jx-navbar,.jx-nav,.jx-nav button,.jx-overview,.jx-overview span,.jx-steppers,.jx-steppers button,.jx-slate-name h3,.jx-state,.jx-monitor header,.jx-monitor footer,.jx-monitor-label,.jx-tabs,.jx-tabs button,.jx-note-foot,.jx-cell-foot,.jx-cutlist,.jx-cuts,.jx-cuts button {display:flex;align-items:center;min-width:0;}
.jx-signature {gap:8px;padding-right:12px;border-right:1px solid var(--jx-edge);flex:none;}
.jx-signature b {display:block;font-size:20px;line-height:1.13;letter-spacing:.14em;}
.jx-signature span {display:block;line-height:1.1;margin-top:4px;font:700 9px var(--jx-mono);letter-spacing:.15em;color:var(--jx-mint);}
.jx-project {flex:1;min-width:0;}
.jx-project h2,.jx-project>div span,.jx-slate-name>span,.jx-cell-name,.jx-monitor footer strong,.jx-tile strong,.jx-tile small {white-space:nowrap;text-overflow:ellipsis;overflow:hidden;}
.jx-project h2 {font-weight:620;font-size:clamp(15px,1.38cqi,18px);line-height:1.4;letter-spacing:.015em;}
.jx-project>div {gap:10px;font-size:11px;color:var(--jx-fog);margin-top:2px;}
.jx-project>div span:first-child {flex:none;max-width:100%;font-variant-numeric:tabular-nums;}
.jx-project>div b {color:var(--jx-gold);white-space:nowrap;}
.jx-net,.jx-headtools,.jx-head-action {flex:none;gap:8px;}
.jx-net {font-size:12px;color:var(--jx-fog);white-space:nowrap;}
.jx-net strong {font:600 12px var(--jx-mono);color:var(--jx-white);border-inline-start:1px solid var(--jx-edge);padding-inline-start:10px;}
.jx-net i,.jx-monitor-label i,.jx-state::before {width:7px;height:7px;border-radius:50%;background:var(--jx-gold);flex:none;}
.jx-net[data-online=true] i,.jx-monitor-label i {background:var(--jx-mint);box-shadow:0 0 0 4px color-mix(in srgb,var(--jx-mint) 12%,transparent);}
.jx-head-action,.jx-monitor header button,.jx-steppers button {appearance:none;font-size:13px;font-weight:580;line-height:1.25;justify-content:center;color:inherit;border:1px solid var(--jx-edge);background:transparent;border-radius:7px;min-height:34px;padding:7px 11px;}
.jx-head-action:has(svg:only-child) {padding-inline:8px;}
.jx-head-action.jx-show {background:var(--jx-gold);border-color:transparent;color:var(--jx-night);font-weight:700;padding-inline:16px;}
.jx-head-action:hover:not(:disabled),.jx-monitor :is(header,footer) button:hover:not(:disabled) {background:var(--jx-edge);color:var(--jx-white);}
.jx-head-action.jx-show:hover:not(:disabled) {background:color-mix(in srgb,var(--jx-gold) 75%,var(--jx-white));color:var(--jx-night);}
.jx-navbar {display:grid;grid-template-columns:var(--jx-tracks);align-items:center;gap:var(--jx-gap);}
.jx-nav {display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:0;grid-column:2;grid-row:1;}
.jx-nav button {justify-content:center;}
.jx-nav :is(span,small) {min-width:0;}
.jx-nav button>span {overflow:hidden;text-overflow:ellipsis;}
.jx-nav small {flex:none;}
.jx-navbar .jx-overview {display:contents;}
.jx-overview .jx-runtime {grid-column:1;grid-row:1;justify-self:start;gap:8px;}
.jx-overview .jx-progress-group {grid-column:3;grid-row:1;justify-self:end;gap:12px;}
.jx-overview .jx-runtime svg {color:var(--jx-accent);}
.jx-progress-group b,.jx-runtime b {font-family:var(--jx-mono);font-size:13px;}

.jx-nav button {position:relative;gap:6px;min-height:44px;padding:5px 8px;color:var(--jx-low);border:0;background:none;font-size:13px;font-weight:580;white-space:nowrap;}
.jx-nav button:hover:not(:disabled) {color:var(--jx-ink);background:var(--jx-panel);}
.jx-nav button[aria-current=page] {color:var(--jx-accent);font-weight:720;}
.jx-nav button[aria-current=page]::after {content:'';position:absolute;inset:auto 6px -1px;height:3px;border-radius:3px 3px 0 0;background:var(--jx-accent);}
.jx-nav small {font:600 11px var(--jx-mono);border-radius:5px;background:var(--jx-panel);padding:2px 5px;}
.jx-nav button[aria-current=page] small {background:var(--jx-soft);}
.jx-short {display:none;}
.jx-overview {color:var(--jx-low);gap:17px;font-size:12px;white-space:nowrap;}
.jx-overview b {color:var(--jx-ink);font-weight:640;}
.jx-overview span {gap:5px;}
.jx-meter {height:5px;width:62px;border-radius:4px;overflow:hidden;background:var(--jx-rule);}
.jx-meter i {height:100%;background:var(--jx-ocean);}

/* Equal side tracks keep the monitor on the same axis as the project and shot, regardless of text length. */
.jx-root .jx-section {padding-block:var(--jx-gap) var(--jx-inset);}
.jx-root .jx-section,.jx-root .jx-desk,.jx-booth,.jx-bins,.jx-picker,.jx-setup-stack {display:grid;min-width:0;grid-template-columns:minmax(0,1fr);gap:var(--jx-gap);align-items:start;}
.jx-slate-wrap {min-width:0;scroll-margin-block-start:var(--jx-gap);}
.jx-slate {min-height:48px;min-width:0;}
.jx-slug {justify-self:start;display:flex;align-items:center;gap:12px;color:var(--jx-low);font-family:var(--jx-mono);}
.jx-slug b {display:inline-flex;justify-content:center;align-items:center;min-height:36px;min-width:78px;padding:4px 12px;color:var(--jx-mint);background:var(--jx-night);font-size:16px;border-radius:7px;}
.jx-slug small {font-size:13px;font-weight:600;}
.jx-slate-name {flex:1;min-width:0;}
.jx-slate-name h3 {gap:8px;line-height:1.2;font-size:clamp(17px,1.65cqi,23px);font-weight:670;letter-spacing:.015em;}
.jx-slate-name h3 em {flex:none;font-weight:600;line-height:1.6;font-style:normal;font-size:12px;background:var(--jx-surface);color:var(--jx-low);padding:3px 7px;border-radius:5px;}
.jx-slate-name>span {display:block;color:var(--jx-low);font-size:12px;line-height:1.3;margin-top:5px;}
.jx-state {font-size:12px;font-weight:620;background:color-mix(in srgb,currentColor 9%,var(--jx-surface));gap:7px;padding:5px 10px;border-radius:18px;color:var(--jx-amber);}
.jx-state[data-tone=active]{color:var(--jx-blue);}.jx-state[data-tone=ok]{color:var(--jx-accent);}
.jx-state[data-tone=error]{color:var(--jx-red);}.jx-state[data-tone=wait]{color:var(--jx-purple);}
.jx-state::before {content:'';background:currentColor;}
.jx-root .jx-batch-error {grid-column:1/-1;display:grid;gap:7px;max-height:36vh;overflow:auto;}
.jx-root .jx-batch-error .jx-btn {justify-self:start;}
.jx-root .jx-queue-console .jx-row .jx-select {min-width:65px;}
.jx-root .jx-edit[open]>summary {padding-bottom:10px;border-bottom:1px solid var(--jx-rule);}
.jx-steppers {gap:5px;flex:none;}
.jx-steppers button {padding:6px;width:34px;background:var(--jx-surface);border-color:var(--jx-rule);}
.jx-steppers button:hover:not(:disabled) {border-color:var(--jx-accent);color:var(--jx-accent);}

/* Main row: shared optical cap line and baseline. Height follows the usable central image width. */
.jx-booth {--jx-frame:clamp(138px,calc((100cqi - 20px) * .5625),380px);--jx-height:calc(var(--jx-frame) + var(--jx-heading) + var(--jx-foot));}
.jx-wall {display:contents;}
.jx-booth :is(.jx-browser,.jx-notes,.jx-monitor) {min-width:0;min-height:0;border-radius:var(--jx-corner);box-shadow:var(--jx-shadow);}
.jx-booth .jx-monitor {overflow:hidden;background:var(--jx-night);height:var(--jx-height);display:grid;grid-template-rows:var(--jx-heading) minmax(0,1fr) var(--jx-foot);grid-template-columns:minmax(0,1fr);}
.jx-monitor header,.jx-monitor footer {min-width:0;gap:8px;padding-inline:12px;}
.jx-monitor header {background:linear-gradient(100deg,var(--jx-dusk),var(--jx-night));}
.jx-monitor-label {font-size:13px;gap:9px;font-weight:630;white-space:nowrap;}
.jx-monitor-meta {margin-left:auto;color:var(--jx-fog);font:12px var(--jx-mono);font-variant-numeric:tabular-nums;}
.jx-monitor header button,.jx-monitor footer .jx-steppers button {display:inline-flex;align-items:center;justify-content:center;min-height:27px;width:29px;line-height:1;padding:4px;color:var(--jx-white);background:transparent;border-color:var(--jx-edge);border-radius:5px;}
.jx-screen-frame {position:relative;isolation:isolate;background:var(--jx-dark);height:100%;min-width:0;overflow:hidden;}
.jx-screen-frame::after {content:'';pointer-events:none;position:absolute;inset:12px;opacity:.72;--jx-guide:linear-gradient(var(--jx-white),var(--jx-white));background:var(--jx-guide) left top/15px 1px,var(--jx-guide) right top/15px 1px,var(--jx-guide) left bottom/15px 1px,var(--jx-guide) right bottom/15px 1px,var(--jx-guide) left top/1px 15px,var(--jx-guide) right top/1px 15px,var(--jx-guide) left bottom/1px 15px,var(--jx-guide) right bottom/1px 15px;background-repeat:no-repeat;}
.jx-root .jx-monitor .jx-feature,.jx-empty-frame {display:flex;width:100%;height:100%;align-items:center;justify-content:center;border:none;border-radius:0;background:transparent;color:var(--jx-fog);}
.jx-empty-frame {flex-direction:column;gap:8px;background:repeating-linear-gradient(135deg,transparent 0 17px,var(--dsw-alias-border-inverted2) 17px 18px);}
.jx-empty-frame svg {color:var(--jx-gold);}
.jx-root .jx-monitor .jx-feature img {width:100%;height:100%;object-fit:contain;}
.jx-monitor footer strong {font-size:13px;font-weight:560;flex:1;}
.jx-cue {display:inline-flex;align-items:center;gap:5px;flex:none;font-weight:620;border-radius:4px;color:var(--jx-gold);background:color-mix(in srgb,currentColor 11%,transparent);font-size:11px;padding:2px 6px;}
.jx-cue[data-bound=true] {color:var(--jx-mint);}
.jx-root .jx-monitor :focus-visible,.jx-root .jx-headline :focus-visible,.jx-root .jx-cutlist :focus-visible {outline-color:var(--jx-gold);outline-offset:-2px;}

.jx-bins {grid-column:1/-1;gap:8px;border:1px solid var(--jx-rule);border-radius:var(--jx-corner);padding:0 12px 8px;background:var(--jx-surface);}
.jx-bins {--jx-rail:calc((var(--jx-tile-width) + var(--jx-gap)) * var(--jx-count) - var(--jx-gap) + 4px);}
.jx-bins > * {width:min(100%,max(600px,var(--jx-rail)));margin-inline:auto;min-width:0;}
.jx-bins .jx-bin-head {padding-inline:2px;}
.jx-bin-head {display:flex;align-items:center;min-height:var(--jx-heading);gap:6px 16px;flex-wrap:wrap;padding-block:6px;}
.jx-bin-head>strong {font-size:14px;white-space:nowrap;}
.jx-bin-head>.jx-muted {flex:1;min-width:166px;}
.jx-bin-head .jx-tools {margin-inline-start:auto;justify-content:flex-end;gap:8px;color:var(--jx-low);font-size:12px;}
.jx-root .jx-tools :is(.jx-select,.jx-btn) {min-height:32px;font-size:12px;padding:5px 9px;}
.jx-numeric {color:var(--jx-accent);font:600 12px var(--jx-mono);margin-left:6px;}
.jx-reel {display:flex;overflow-x:auto;overflow-y:hidden;position:relative;min-width:0;scroll-snap-type:x proximity;overscroll-behavior-x:contain;}
.jx-cell {--jx-kind:var(--jx-mint);flex:1 0 var(--jx-tile-width);max-width:260px;background:var(--jx-panel);border:1px solid var(--jx-rule);border-radius:8px;scroll-snap-align:center;min-width:0;overflow:hidden;}
.jx-reel {justify-content:safe center;scrollbar-width:thin;gap:var(--jx-gap);padding:2px 2px 4px;}
.jx-bins[data-compact=true] .jx-cell {max-width:none;}
.jx-bins[data-compact=true] .jx-cell-photo {max-height:138px;}
.jx-bins[data-compact=true] .jx-cell:only-child {display:grid;grid-template-columns:minmax(140px,42%) minmax(0,1fr);align-items:center;}
.jx-bins[data-compact=true] .jx-cell:only-child .jx-cell-foot {height:auto;flex-wrap:wrap;gap:4px 8px;padding:8px 12px;}
.jx-bins[data-compact=true] .jx-cell:only-child .jx-cell-name {min-width:70px;}
.jx-cell[data-kind=character] {--jx-kind:var(--dsw-alias-chart-tools);}
.jx-cell[data-kind=item] {--jx-kind:var(--jx-gold);}
.jx-cell[data-kind=tail_frame],.jx-cell[data-kind=blocking_plate] {--jx-kind:var(--dsw-alias-toast-action);}
.jx-cell[data-focused=true] {border-color:var(--jx-accent);box-shadow:0 0 0 1px var(--jx-accent);}
.jx-cell[data-focused=true] .jx-cell-foot {background:var(--jx-soft);}
.jx-cell-photo {position:relative;isolation:isolate;aspect-ratio:16/9;overflow:hidden;background:var(--jx-night);}
.jx-root .jx-cell-photo .jx-thumb,.jx-slot-blank {width:100%;height:100%;border:0;border-radius:0;background:transparent;color:var(--jx-fog);}
.jx-root .jx-cell-photo img {object-fit:contain;}
.jx-slot-blank {display:flex;align-items:center;flex-direction:column;justify-content:center;gap:4px;background:repeating-linear-gradient(-45deg,transparent 0 10px,var(--dsw-alias-border-inverted2) 10px 11px);padding-top:10px;font-size:11px;}
.jx-kind,.jx-suggest {position:absolute;left:5px;top:5px;pointer-events:none;border-radius:4px;padding:2px 6px;font-size:10px;font-weight:600;line-height:1.5;color:var(--jx-white);background:var(--dsw-alias-bg-mask-photo);}
.jx-kind {border-inline-start:3px solid var(--jx-kind);}
.jx-suggest {top:auto;bottom:4px;left:auto;right:5px;color:var(--jx-night);background:var(--jx-gold);}
.jx-cell-foot {padding:0 9px;height:35px;gap:4px;}
.jx-cell-name,.jx-swap {border:0;background:transparent;color:var(--jx-ink);font-size:13px;line-height:28px;font-weight:610;padding:0;}
.jx-cell-name {flex:1;text-align:left;}
.jx-swap {flex:none;font-size:12px;color:var(--jx-accent);font-weight:500;}
.jx-cell-name:hover:not(:disabled),.jx-swap:hover:not(:disabled) {text-decoration:underline;}
.jx-notes,.jx-picker {min-width:0;overflow:hidden;background:var(--jx-surface);border:1px solid var(--jx-rule);border-radius:12px;box-shadow:var(--jx-shadow);}
.jx-notes {display:flex;flex-direction:column;height:clamp(236px,40dvh,360px);}
.jx-tabs {flex:none;min-height:calc(var(--jx-heading) - 1px);gap:4px;padding:4px 8px;border-bottom:1px solid var(--jx-rule);}
.jx-tabs button {flex:1;gap:5px;justify-content:center;padding:7px 2px;border:0;border-radius:6px;font-size:12px;font-weight:600;line-height:1.5;color:var(--jx-low);background:transparent;}
.jx-tabs button:hover {background:var(--jx-panel);}
.jx-tabs button[aria-pressed=true] {background:var(--jx-soft);color:var(--jx-accent);}
.jx-paper,.jx-plot {flex:1;overflow:auto;padding:13px 15px;overscroll-behavior:contain;min-height:0;}
.jx-plot {padding:10px;}
.jx-paper p {color:var(--jx-low);font-size:14px;line-height:1.85;white-space:pre-wrap;}
.jx-paper p+p {margin-top:11px;}
.jx-paper p[data-speech=true] {padding:9px 12px;border-radius:0 7px 7px 0;background:color-mix(in srgb,var(--jx-purple) 6%,var(--jx-surface));border-inline-start:3px solid var(--jx-purple);color:var(--jx-ink);}
.jx-paper b {font-size:12px;display:block;color:var(--jx-purple);font-weight:640;}
.jx-paper time {padding:3px 6px;margin-inline-end:5px;background:var(--jx-soft);color:var(--jx-accent);font:600 12px var(--jx-mono);border-radius:4px;}
.jx-note-edit {display:flex;flex-direction:column;gap:8px;}
.jx-note-edit .jx-textarea {min-height:150px;}
.jx-note-edit .jx-advanced {display:grid;gap:8px;}
.jx-note-foot {flex:none;min-height:calc(var(--jx-foot) - 1px);gap:8px;justify-content:space-between;color:var(--jx-low);font-size:12px;padding:4px 12px;border-top:1px solid var(--jx-rule);}
.jx-note-foot strong {font:600 12px var(--jx-mono);}
.jx-plate {padding:9px 2px 0;}
.jx-picker {grid-column:1/-1;padding:var(--jx-inset);max-height:56vh;overflow:auto;overscroll-behavior:contain;}
.jx-gallery {display:grid;grid-template-columns:repeat(auto-fill,minmax(min(165px,100%),1fr));gap:12px;}
.jx-tile {min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:6px;align-content:start;}
.jx-tile .jx-thumb {width:100%;aspect-ratio:16/10;}
.jx-cutlist {display:grid;grid-template-columns:108px minmax(0,1fr) 108px;padding:8px 12px;gap:var(--jx-gap);border-radius:var(--jx-corner);min-width:0;}
.jx-cuthead,.jx-cut-total {font-size:12px;display:flex;gap:6px;align-items:center;}
.jx-cut-total {justify-content:flex-end;font:600 13px var(--jx-mono);color:var(--jx-fog);}
.jx-cuthead span {color:var(--jx-fog);font:12px var(--jx-mono);}
.jx-cuts {position:relative;justify-content:safe center;gap:4px;overflow:auto;overscroll-behavior-x:contain;background:repeating-linear-gradient(90deg,var(--jx-edge) 0 1px,transparent 1px 9px) left top/100% 4px no-repeat;padding:8px 0 3px;}
.jx-cuts button {flex:none;gap:8px;justify-content:space-between;color:var(--jx-white);border:0;border-radius:4px;background:var(--jx-dusk);border-top:3px solid var(--jx-mint);font:12px/1.3 var(--jx-mono);padding:7px 8px;}
.jx-cuts button span {font-size:11px;color:var(--jx-fog);}
.jx-cuts button[data-tone=wait] {border-color:var(--dsw-alias-chart-tools);}
.jx-cuts button[data-tone=blocked] {border-color:var(--dsw-alias-hovercard-state-error);}
.jx-cuts button[data-tone=done] {border-color:var(--dsw-alias-state-success-secondary);}
.jx-cuts button:hover {background:var(--jx-edge);}
.jx-cuts button[aria-current=step] {border-color:var(--jx-gold);background:var(--jx-gold);color:var(--jx-night);}
.jx-cuts button[aria-current=step] span {color:inherit;}
.jx-cuts {scrollbar-width:thin;}
.jx-cuts button {min-height:34px;min-width:max-content;white-space:nowrap;}
.jx-root .jx-dock {display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:8px;min-width:0;padding:8px var(--jx-inset);background:var(--jx-surface);border:1px solid var(--jx-rule);border-radius:var(--jx-corner);}
.jx-dock .jx-grow {min-width:0;text-align:center;}
.jx-root .jx-dock .jx-btn {justify-self:end;color:var(--jx-white);background:var(--jx-night);}
.jx-dock label {justify-self:start;}
.jx-edit summary,.jx-reports>summary {font-weight:650;font-size:14px;}
.jx-edit summary svg,.jx-reports>summary svg {vertical-align:middle;margin-right:8px;color:var(--jx-accent);}
.jx-root .jx-edit[open] .jx-advanced {color:var(--jx-low);}
.jx-reports details[open]>.jx-row {padding-block:9px;border-bottom:1px solid var(--jx-rule);}
.jx-root .jx-start {grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr);align-items:center;gap:var(--jx-gap);padding:24px var(--jx-inset);border-radius:var(--jx-corner);overflow:hidden;background:radial-gradient(ellipse at 95% 115%,color-mix(in srgb,var(--jx-ocean) 38%,var(--jx-night)),transparent 67%),linear-gradient(112deg,var(--jx-night),var(--jx-dusk));}
.jx-start-brand {max-width:480px;}
.jx-start:not(:has(.jx-shortcuts)) .jx-start-brand:only-child {justify-self:center;}
.jx-start-brand h2 {font-size:clamp(21px,2.15cqi,32px);font-weight:650;line-height:1.32;margin:10px 0 6px;}
.jx-start-brand p {color:var(--jx-fog);font-size:14px;line-height:1.7;margin-bottom:16px;}
.jx-kicker {letter-spacing:.16em;font:700 11px var(--jx-mono);color:var(--jx-mint);}
.jx-shortcuts {display:grid;gap:7px;min-width:0;}
.jx-shortcuts button {display:flex;align-items:center;gap:14px;text-align:left;padding:10px 15px;border:1px solid var(--jx-edge);border-radius:9px;background:color-mix(in srgb,var(--jx-white) 6%,transparent);color:var(--jx-white);min-width:0;}
.jx-shortcuts button:hover:not(:disabled) {border-color:var(--jx-mint);background:var(--jx-edge);}
.jx-shortcuts button span:nth-child(2) {flex:1;min-width:0;}
.jx-shortcuts strong,.jx-shortcuts small {display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.jx-shortcuts strong {font-size:14px;font-weight:580;}
.jx-shortcuts small {color:var(--jx-fog);font-size:11px;margin-top:4px;}
.jx-project-no {font:600 15px var(--jx-mono);color:var(--jx-mint);}
.jx-start-art {width:100%;max-height:182px;color:var(--jx-mint);}

/* Align each field with its action, not with the two-line label + field box. */
.jx-root .jx-setup-stack {align-content:start;}
.jx-root .jx-field-row {display:grid;align-items:end;gap:8px;grid-template-columns:minmax(0,1fr) auto;}
.jx-root .jx-path-row {grid-template-columns:minmax(0,1fr) auto auto;}
.jx-root .jx-single-row {grid-template-columns:minmax(86px,.5fr) minmax(0,1fr) auto;}
.jx-root .jx-mode-row {grid-template-columns:repeat(2,minmax(0,1fr));}
.jx-root .jx-spec-row {grid-template-columns:repeat(3,minmax(0,1fr));}
.jx-spec-row>label:first-child {grid-column:1/-1;}
.jx-root .jx-field-row>* {min-width:0;}
.jx-root .jx-field-row :is(input,select,button),.jx-root .jx-setup-options>label>.jx-select {height:var(--jx-control);min-height:var(--jx-control);padding-block:5px;}
.jx-root :is(.jx-setup,.jx-upload) label:not(.jx-row) {display:grid;gap:6px;grid-template-columns:minmax(0,1fr);align-items:end;min-width:0;font-size:12px;font-weight:560;color:var(--jx-low);}
.jx-root .jx-setup :is(input,select) {font-size:13px;font-weight:440;}
.jx-root .jx-setup-options>.jx-btn-primary {min-height:40px;font-size:14px;}
.jx-naming-block {display:grid;gap:8px;padding-top:12px;border-top:1px solid var(--jx-rule);}
.jx-naming-block .jx-pre>div {font:12px/1.7 var(--jx-mono);white-space:nowrap;}
.jx-naming-block ul {margin:0;padding-left:18px;color:var(--jx-low);font-size:12px;line-height:1.7;}
.jx-progress-block {display:grid;gap:6px;padding:8px 0;}
.jx-progress-block progress {width:100%;height:10px;accent-color:var(--jx-accent);}
.jx-root .jx-profile {grid-column:1/-1;min-height:48px;padding:8px var(--jx-inset);}
.jx-profile>.jx-muted {min-width:0;flex:1 1 300px;}
.jx-root .jx-batch-picks {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;}
.jx-root .jx-batch-picks>strong {grid-column:1/-1;text-align:start;}
.jx-root .jx-batch-picks .jx-btn {height:100%;padding-inline:6px;}
.jx-root .jx-queue-title {order:-1;}
.jx-root .jx-queue-console>.jx-row:not(.jx-queue-title) {align-items:center;gap:8px;}
.jx-root .jx-queue-stats {background:var(--jx-night);color:var(--jx-white);border-radius:10px;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));padding:15px 10px;gap:8px;}
.jx-queue-stats span {--bar:var(--jx-mint);display:grid;position:relative;gap:4px;text-align:center;font-size:11px;color:var(--jx-fog);padding-bottom:9px;}
.jx-queue-stats span::after,.jx-queue-stats span i {position:absolute;content:'';left:0;bottom:0;height:3px;border-radius:4px;background:var(--jx-edge);}
.jx-queue-stats span::after {width:100%;}.jx-queue-stats span i {background:var(--bar);}
.jx-queue-stats [data-state=running] {--bar:var(--dsw-alias-chart-messages);}.jx-queue-stats [data-state=waiting] {--bar:var(--dsw-alias-chart-tools);}.jx-queue-stats [data-state=review] {--bar:var(--jx-gold);}.jx-queue-stats [data-state=done] {--bar:var(--dsw-alias-state-success-secondary);}
.jx-queue-stats strong {font:650 23px var(--jx-mono);color:var(--bar);}
.jx-root .jx-quote {border-color:var(--jx-gold);}
.jx-root .jx-quote .jx-btn-primary {background:var(--jx-gold);color:var(--jx-night);}
.jx-root .jx-preview .jx-preview-stage {background:var(--jx-night);color:var(--jx-white);}
.jx-preview .jx-preview-stage :is(.jx-warn,.jx-muted) {color:var(--jx-fog);}
.jx-preview .jx-preview-header {padding:2px 0 8px;}
.jx-root .jx-preview .jx-preview-tools output {font:600 13px var(--jx-mono);color:var(--jx-accent);}

/* No viewport-derived horizontal breakpoints: the same layout runs in the main slot and the side tab. */
@container (min-width:700px) {
  .jx-booth {grid-template-columns:repeat(2,minmax(0,1fr));--jx-frame:clamp(198px,min(40cqi,34dvh),355px);}
  .jx-booth .jx-monitor {grid-row:1;grid-column:1/-1;}
  .jx-booth .jx-browser,.jx-booth .jx-notes {height:clamp(248px,32dvh,348px);grid-row:2;}
  .jx-booth .jx-browser {grid-column:1;}
  .jx-booth .jx-notes {grid-column:2;}
  .jx-root .jx-start {grid-template-columns:repeat(2,minmax(0,1fr));}
}
@container (min-width:900px) {
  .jx-root .jx-setup,.jx-root .jx-production {grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch;}
  .jx-setup-stack {grid-column:1;}
  .jx-setup-options {grid-column:2;}
  .jx-setup-options>.jx-btn-primary {margin-top:auto;}
  .jx-root .jx-setup-stack:has(.jx-setup-link) {grid-template-rows:minmax(min-content,1fr) auto;align-items:stretch;align-content:stretch;}
  .jx-root .jx-setup-stack:not(:has(.jx-setup-link)) {grid-template-rows:minmax(min-content,1fr);align-content:stretch;}
  .jx-root .jx-setup-source {align-self:stretch;}
  .jx-root .jx-setup-source>.jx-muted:last-child {margin-top:auto;}
  .jx-batch,.jx-payment {grid-column:1;}
  .jx-queue-console {grid-column:2;grid-row:1/span 2;}
  .jx-production:has(.jx-batch-error) .jx-queue-console {grid-row:2/span 2;}
  .jx-root .jx-production>.jx-batch-error {grid-row:1;}
  .jx-root .jx-production>.jx-quote {grid-column:1/-1;}
  .jx-batch>.jx-btn:last-child,.jx-payment>.jx-row:last-child {margin-top:auto;}
  .jx-root .jx-payment {align-self:stretch;}
}
@container (min-width:1000px) {
  .jx-booth {grid-template-columns:var(--jx-tracks);--jx-mid:calc(min(100cqi,var(--jx-bound)) - 2 * (var(--jx-pad) + var(--jx-side) + var(--jx-gap)));--jx-frame:clamp(260px,min(calc(var(--jx-mid) * .5625),44dvh),564px);}
  .jx-booth .jx-browser,.jx-booth .jx-monitor,.jx-booth .jx-notes {grid-row:1;height:var(--jx-height);}
  .jx-booth .jx-browser {grid-column:1;}
  .jx-booth .jx-monitor {grid-column:2;}
  .jx-booth .jx-notes {grid-column:3;}
  .jx-review .jx-booth {--jx-frame:clamp(260px,min(calc(var(--jx-mid) * .5625),54dvh),590px);}
}
@container (width < 1510px) {
  .jx-navbar {grid-template-columns:repeat(1,minmax(0,1fr));}
  .jx-navbar .jx-overview {display:none;}
  .jx-nav {grid-column:1/-1;display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:0;}
  .jx-nav button {justify-content:center;}
  .jx-headtools button:not(.jx-show)>span {display:none;}
  .jx-headtools .jx-head-action:not(.jx-show) {padding-inline:8px;}
  .jx-headtools .jx-head-action.jx-show {padding-inline:12px;}
}
@container (width < 1120px) {
  .jx-net strong {display:none;}
}
@container (700px <= width < 1000px) {
  .jx-root .jx-section.jx-board {padding-top:8px;}
  .jx-booth,.jx-desk {--jx-gap:10px;--jx-heading:40px;--jx-foot:36px;}
  .jx-root .jx-slate {min-height:42px;}
  .jx-browser[data-expanded=false] .jx-shot-tools {padding-bottom:0;border-bottom:none;gap:0;}
  .jx-browser[data-expanded=false] :is(.jx-shot-search,.jx-shot-filters,.jx-shot-pages) {display:none;}
  .jx-index-toggle {display:inline-flex;}
  .jx-browser[data-expanded=true] .jx-shot-tools {gap:4px;padding-bottom:5px;}
  .jx-browser .jx-shot-bar strong {font-size:13px;}
  .jx-browser .jx-shot-count {display:none;}
  .jx-root .jx-booth .jx-browser[data-expanded=true] {overflow:auto;}
  .jx-browser[data-expanded=true] .jx-shot-track {min-height:98px;}
}
@container (width < 1000px) {
  .jx-headline,.jx-slate {grid-template-columns:204px minmax(0,1fr) 204px;}
  .jx-net,.jx-start-art {display:none;}
  .jx-root .jx-start:not(:has(.jx-shortcuts)) {grid-template-columns:minmax(0,1fr);}
  .jx-signature {border:none;padding:0;}
  .jx-shot-actions {gap:8px;}
  .jx-booth .jx-tabs button {font-size:13px;}
}
@container (width < 900px) {
  .jx-nav button {padding-inline:4px;}.jx-nav small {display:none;}
}
@container (width < 700px) {
  .jx-headline {grid-template-columns:auto minmax(0,1fr);gap:8px;padding-block:10px;min-height:0;}
  .jx-signature {gap:6px;}.jx-signature b {font-size:17px;}.jx-signature svg {width:28px;}
  .jx-project {grid-row:2;grid-column:1/-1;}.jx-project>div {margin-top:0;}
  .jx-headtools {grid-row:1;grid-column:2;gap:6px;}
  .jx-head-action,.jx-head-action.jx-show {min-height:32px;padding:5px 8px;font-size:12px;}
  .jx-nav {display:grid;grid-template-columns:repeat(6,minmax(0,1fr));}
  .jx-nav button {justify-content:center;flex-direction:column;gap:4px;padding:8px 0;min-height:50px;font-size:11px;line-height:1.3;}
  .jx-nav button span:not(.jx-short) {display:none;}.jx-nav .jx-short {display:block;}
  .jx-slate {grid-template-columns:74px minmax(0,1fr) 74px;gap:8px;}
  .jx-slug {display:grid;gap:2px;text-align:center;}.jx-slug b {font-size:13px;min-width:0;min-height:26px;padding:4px 7px;}.jx-slug small {font-size:11px;}
  .jx-slate-name h3 {font-size:15px;gap:4px;}.jx-slate-name>span {font-size:11px;}.jx-steppers button {width:32px;min-height:32px;}
  .jx-shot-actions {display:contents;}.jx-shot-actions .jx-state {grid-row:2;grid-column:1/-1;justify-self:center;min-height:22px;padding-block:2px;font-size:11px;}
  .jx-shot-actions .jx-steppers {grid-row:1;grid-column:3;justify-self:end;}
  .jx-booth {--jx-heading:36px;--jx-foot:36px;}
  .jx-booth .jx-monitor {grid-row:1;}.jx-booth .jx-browser {grid-row:2;}
  .jx-monitor header,.jx-monitor footer {padding-inline:9px;gap:7px;}
  .jx-monitor-meta {font-size:11px;}.jx-monitor footer strong {font-size:12px;}
  .jx-cutlist {grid-template-columns:minmax(0,1fr) auto;}
  .jx-cuthead {grid-row:1;grid-column:1;}.jx-cut-total {grid-row:1;grid-column:2;}
  .jx-cuts {grid-column:1/-1;grid-row:2;}
  .jx-bin-head {gap:6px 10px;}.jx-bin-head>.jx-muted {font-size:11px;min-width:0;flex-basis:auto;}
  .jx-bin-head .jx-tools {width:100%;justify-content:space-between;flex-wrap:wrap;}
  .jx-bins {padding-inline:8px;}.jx-cutlist {gap:8px;}.jx-cell {flex-basis:var(--jx-tile-width);}
  .jx-gallery {grid-template-columns:repeat(2,minmax(0,1fr));}
  .jx-root .jx-start {padding:16px var(--jx-inset);gap:12px;}.jx-shortcuts button {gap:9px;padding:9px;}
  .jx-queue-stats strong {font-size:18px;}.jx-root .jx-queue-stats {gap:4px;padding:10px 5px;}
}
@container (width < 540px) {
  .jx-root .jx-path-row,.jx-root .jx-mode-row,.jx-root .jx-single-row {grid-template-columns:repeat(2,minmax(0,1fr));}
  .jx-path-row>:first-child,.jx-single-row>button {grid-column:1/-1;}
  .jx-root .jx-dock {grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;padding:8px;}
  .jx-dock>.jx-btn {grid-column:2;grid-row:1/span 2;}.jx-dock>.jx-grow {text-align:start;}
  .jx-root .jx-queue-stats {font-size:11px;}
  .jx-root .jx-setup-stack,.jx-root .jx-setup-options {gap:12px;}
}
@container (width < 400px) {
  .jx-bins[data-compact=true] .jx-cell:only-child {display:block;}
  .jx-signature svg {display:none;}.jx-headtools .jx-show svg {display:none;}.jx-headtools .jx-head-action {padding:5px 7px;}
  .jx-cuthead {font-size:11px;}.jx-cutlist {padding:8px;}.jx-shortcuts strong {font-size:12px;}
  .jx-root .jx-mode-row,.jx-root .jx-query-row {grid-template-columns:minmax(0,1fr);}
  .jx-root .jx-batch-picks {grid-template-columns:repeat(2,minmax(0,1fr));}
  .jx-batch-picks>:first-child {grid-column:1/-1;}
  .jx-root .jx-tools {gap:5px;font-size:11px;}.jx-root .jx-tools .jx-row {gap:5px;}
  .jx-root .jx-head-action {white-space:nowrap;}
  .jx-root .jx-signature {padding-right:0;}
  .jx-tabs button {white-space:nowrap;}
  .jx-tabs button svg {display:none;}
  .jx-slate-name h3 em {padding-inline:4px;}
  .jx-root .jx-bin-head>.jx-muted {flex:1 1 100%;}
  .jx-root .jx-bins .jx-tools :is(.jx-btn,.jx-select) {padding-inline:6px;}
}
@container (width < 330px) {
  .jx-headline .jx-net,.jx-headline .jx-signature b {display:none;}
  .jx-headline .jx-signature svg {display:block;width:24px;}
  .jx-headline .jx-signature span {display:none;}
  .jx-root .jx-shot-locate {max-width:62px;}
  .jx-root .jx-bin-head .jx-tools {align-items:stretch;}
  .jx-root .jx-tools .jx-row {display:grid;grid-template-columns:auto minmax(0,1fr);}
  .jx-root .jx-tools :is(.jx-row,.jx-btn) {flex-basis:100%;}
  .jx-root .jx-spec-row {grid-template-columns:repeat(2,minmax(0,1fr));}
  .jx-spec-row>label:last-child {grid-column:1/-1;}
  .jx-root .jx-queue-stats {gap:3px;}
  .jx-queue-stats strong {font-size:15px;}
}
`;
