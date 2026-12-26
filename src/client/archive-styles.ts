export const ARCHIVE_CSS = `
.jx-shelf-head,.jx-shelf-head h2,.jx-shelf-tabs,.jx-shelf-nav,.jx-shelf-nav form,.jx-shelf-script,.jx-shelf-pager,.jx-shelf-tags {display:flex;align-items:center;gap:8px;min-width:0;}
.jx-shelf-head {justify-content:space-between;gap:12px;padding:var(--jx-inset);background:linear-gradient(112deg,var(--jx-night),var(--jx-dusk));color:var(--jx-white);border-radius:var(--jx-corner);}
.jx-shelf-head h2 {font-size:18px;font-weight:650;}.jx-shelf-head h2 svg {color:var(--jx-mint);}.jx-shelf-head p {margin-top:4px;color:var(--jx-fog);font-size:12px;}
.jx-root .jx-shelf-save {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) auto;align-items:center;}
.jx-shelf-note {grid-column:1/-1;border-top:1px solid var(--jx-rule);padding-top:10px;}.jx-shelf-buttons {justify-content:flex-end;}
.jx-shelf-source span,.jx-shelf-main h3,.jx-shelf-main>.jx-muted {display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.jx-shelf-script .jx-select {flex:1;}
@container (750px <= width < 1050px){.jx-shelf-buttons{grid-column:1/-1;}.jx-shelf-script{grid-column:1/-1;}}
@container (width < 620px){.jx-shelf-buttons .jx-btn{flex:1 1 120px;}}.jx-shelf-nav {justify-content:space-between;flex-wrap:wrap;gap:var(--jx-gap);}
.jx-shelf-nav form {flex:1 1 290px;max-width:520px;}.jx-shelf-nav .jx-input {flex:1;}
.jx-shelf-tabs {padding:4px;background:var(--jx-panel);border:1px solid var(--jx-rule);border-radius:var(--jx-corner);gap:4px;}
.jx-root .jx-shelf-tabs button {font-size:13px;background:none;border-color:transparent;color:var(--jx-low);min-height:32px;padding:5px 12px;}
.jx-root .jx-shelf-tabs button[aria-pressed=true] {color:var(--jx-accent);background:var(--jx-surface);border-color:var(--jx-rule);box-shadow:inset 0 -2px var(--jx-accent);}
.jx-shelf-layout,.jx-shelf-item,.jx-shelf-line {display:grid;grid-template-columns:minmax(0,1fr);gap:var(--jx-gap);align-items:start;min-width:0;}
.jx-root .jx-shelf-list {gap:0;}.jx-shelf-list>.jx-row {min-height:36px;padding-bottom:10px;}
.jx-shelf-item {grid-template-columns:40px minmax(0,1fr) auto;align-items:center;padding:14px 8px;border-top:1px solid var(--jx-rule);--jx-tag:var(--jx-accent);}
.jx-shelf-item[data-kind=script] {--jx-tag:var(--jx-blue);}.jx-shelf-item[data-kind=snapshot] {--jx-tag:var(--jx-purple);}
.jx-shelf-item[data-active=true] {box-shadow:inset 3px 0 var(--jx-tag);background:var(--jx-soft);}
.jx-shelf-icon,.jx-shelf-tags b {border-radius:7px;color:var(--jx-tag);background:color-mix(in srgb,var(--jx-tag) 10%,var(--jx-surface));}
.jx-shelf-icon {display:grid;place-items:center;width:40px;height:46px;}.jx-shelf-tags b {padding:2px 8px;}
.jx-shelf-main {min-width:0;}.jx-shelf-main h3 {margin-top:5px;font-size:15px;}.jx-shelf-tags {gap:4px 12px;flex-wrap:wrap;color:var(--jx-low);font-size:12px;}
.jx-shelf-tags:last-child {margin-top:5px;}.jx-shelf-tags code {color:var(--jx-low);font:11px var(--jx-mono);}.jx-shelf-pager {font:12px var(--jx-mono);}
.jx-root .jx-shelf-pager button {width:32px;min-height:32px;padding:4px;}.jx-shelf-empty {display:grid;justify-items:center;align-content:center;gap:8px;color:var(--jx-low);}
.jx-shelf-reader {position:sticky;top:var(--jx-gap);max-height:calc(100dvh - 100px);overflow:auto;scroll-margin-block:12px;}
.jx-shelf-paper {min-height:96px;overflow:auto;overscroll-behavior:contain;padding:12px 16px;background:var(--jx-panel);border-radius:8px;font-size:14px;line-height:1.85;}
.jx-shelf-line {grid-template-columns:38px minmax(0,1fr);gap:8px;white-space:pre-wrap;}.jx-shelf-line small {font:11px/2.4 var(--jx-mono);color:var(--jx-low);text-align:end;}
.jx-shelf-paper article+article {border-top:1px solid var(--jx-rule);padding-top:12px;margin-top:16px;}.jx-shelf-paper h4,.jx-shelf-paper summary {color:var(--jx-accent);}.jx-shelf-paper p {white-space:pre-wrap;margin-block:6px;}
.jx-root .jx-compare {border-color:var(--jx-ocean);scroll-margin-block:12px;}.jx-compare ul {overflow:auto;max-height:220px;padding-inline-start:20px;}.jx-compare li {padding-block:4px;}
@container (min-width:1050px){
 .jx-shelf-layout[data-reading=true]{grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);}
 .jx-shelf-layout[data-reading=true] .jx-shelf-item {grid-template-columns:40px minmax(0,1fr);}
 .jx-shelf-layout[data-reading=true] .jx-shelf-actions {grid-column:2;}
}
@container (width < 1050px){
 .jx-shelf-reader {position:static;grid-row:1;max-height:68dvh;}
 .jx-root .jx-shelf-save {grid-template-columns:minmax(0,1fr) auto;}.jx-shelf-source {grid-column:1/-1;}
}
@container (width < 750px){
 .jx-shelf-head {flex-wrap:wrap;}.jx-shelf-head h2 {font-size:16px;}
 .jx-root .jx-shelf-save {grid-template-columns:minmax(0,1fr);}.jx-shelf-nav form {max-width:none;}
 .jx-shelf-tabs {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));width:100%;gap:3px;}.jx-root .jx-shelf-tabs button {padding:5px 1px;font-size:12px;}
 .jx-shelf-item {grid-template-columns:minmax(0,1fr);gap:8px;}.jx-shelf-icon {display:none;}.jx-shelf-actions {justify-content:flex-end;}
 .jx-shelf-tags {gap:4px 8px;font-size:11px;}.jx-shelf-paper {padding:8px;}.jx-shelf-line {grid-template-columns:24px minmax(0,1fr);}
}
@container (width < 380px){.jx-shelf-tabs {grid-template-columns:repeat(2,minmax(0,1fr));}.jx-shelf-script {display:grid;grid-template-columns:minmax(0,1fr);}.jx-nav button svg {width:15px;}.jx-nav button {font-size:10px;}}
`;
