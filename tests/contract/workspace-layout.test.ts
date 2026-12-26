import assert from 'node:assert/strict';
import test from 'node:test';
import { STUDIO_CSS } from '../../src/client/styles.ts';
import { DIRECTOR_CSS } from '../../src/client/director-styles.ts';
import { LIBRARY_CSS } from '../../src/client/library-styles.ts';

// Layout contracts, not snapshots of a browser. Catch accidental per-panel overrides.
const css = [STUDIO_CSS, DIRECTOR_CSS, LIBRARY_CSS].join('\n');
function px(name: string) {
  const match = new RegExp(`--jx-${name}:\\s*(\\d+)px`).exec(STUDIO_CSS);
  assert.ok(match, name);
  return Number(match[1]);
}
test('主监看、片名和镜头标题共享轴线；通用 flex 规则不能覆盖标题网格', () => {
  assert.match(STUDIO_CSS, /--jx-tracks:\s*var\(--jx-side\) minmax\(0,1fr\) var\(--jx-side\)/);
  assert.match(DIRECTOR_CSS, /\.jx-headline,\.jx-slate\s*\{display:grid;grid-template-columns:var\(--jx-tracks\)/);
  assert.match(DIRECTOR_CSS, /\.jx-booth\s*\{grid-template-columns:var\(--jx-tracks\)/);
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    if (!selectors!.split(',').some((sel) => ['.jx-slate', '.jx-headline', '.jx-booth'].includes(sel.trim()))) continue;
    assert.doesNotMatch(body!, /display:\s*(?:inline-)?flex/);
  }
  const [, small, scale, large] = /--jx-side:clamp\((\d+)px,(\d+)cqi,(\d+)px\)/.exec(STUDIO_CSS)!;
  const boundary = px('bound');
  for (const width of [1000, 1024, 1100, 1280, 1320, 1440, 1600, 1680, 1920, 2560]) {
    const outer = Math.min(boundary, width);
    const side = Math.max(Number(small), Math.min((width * Number(scale)) / 100, Number(large)));
    const leftTrack = px('pad') + side + px('gap');
    const centerTrack = outer - 2 * leftTrack;
    assert.ok(centerTrack >= 440, `image column at ${width}`);
    assert.ok(Math.abs((width - outer) / 2 + leftTrack + centerTrack / 2 - width / 2) < 0.01);
  }
});

test('三栏共用高度；窄栏首行留给监看；图库不按类别改变图框比例', () => {
  assert.match(
    DIRECTOR_CSS,
    /\.jx-booth \.jx-browser,\.jx-booth \.jx-monitor,\.jx-booth \.jx-notes \{grid-row:1;height:var\(--jx-height\)/
  );
  assert.match(DIRECTOR_CSS, /@container \(width < 700px\)[^{]*\{[\s\S]*?\.jx-booth \.jx-monitor \{grid-row:1;\}/);
  assert.match(LIBRARY_CSS, /\.jx-lib-frame\s*\{[^}]*aspect-ratio:16\/10;/);
  assert.doesNotMatch(css, /\[data-kind=[^\]]+\][^{]*\.jx-lib-frame\s*\{[^}]*aspect-ratio/);
  assert.match(DIRECTOR_CSS, /\.jx-bins > \* \{width:min\(100%,max\(600px,var\(--jx-rail\)\)\);margin-inline:auto/);
});
