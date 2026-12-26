/* @jsxRuntime classic */
import * as React from 'react';
import type { ActorPosition } from '../shared/types.ts';

export interface StageCanvasProps {
  positions: Record<string, ActorPosition>;
  colors: Record<string, string>;
  lang?: 'zh' | 'en';
}

const poses: Record<string, string> = {
  站: 'Standing',
  坐: 'Seated',
  蹲: 'Crouched',
  跪: 'Kneeling',
  趴: 'Prone',
  躺: 'Lying',
  卧: 'Lying'
};
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const labelHeight = 22;
const markerRadius = 20;

type Point = { x: number; y: number };
type Label = Point & { width: number };
type Bounds = { left: number; top: number; right: number; bottom: number };

/** Only labels move. Keep the rulers, facing arrows and other labels clear. */
function placeLabel(actor: Point, width: number, bounds: Bounds, actors: Point[], labels: Label[]) {
  if (width + 6 > bounds.right - bounds.left) return;
  const gap = width / 2 + markerRadius + 3;
  const candidates = [
    [0, 34],
    [0, -34],
    [gap, 0],
    [-gap, 0],
    [width / 2, 34],
    [-width / 2, 34],
    [width / 2, -34],
    [-width / 2, -34],
    [0, 60],
    [0, -60]
  ] as const;
  for (const [dx, dy] of candidates) {
    const x = clamp(actor.x + dx, bounds.left + width / 2 + 3, bounds.right - width / 2 - 3);
    const y = actor.y + dy;
    if (y < bounds.top + labelHeight / 2 + 3 || y > bounds.bottom - labelHeight / 2 - 3) continue;
    if (
      actors.some(
        (p) => Math.abs(x - p.x) < width / 2 + markerRadius && Math.abs(y - p.y) < labelHeight / 2 + markerRadius
      )
    )
      continue;
    if (labels.some((p) => Math.abs(x - p.x) < (width + p.width) / 2 + 4 && Math.abs(y - p.y) < labelHeight + 3))
      continue;
    const label = { x, y, width };
    labels.push(label);
    return label;
  }
}

/** Choose one metric 1/2/5 step for both axes, including in wide crowd scenes. */
function gridStep(scale: number, radius: number) {
  // Even narrow panels should show a numbered tick on both sides of zero.
  const target = Math.min(38, radius / 2.5);
  const order = 10 ** Math.floor(Math.log10(target / scale));
  return ([1, 2, 5, 10].find((n) => n * order * scale >= target) ?? 10) * order;
}
const tick = (value: number) => String(Number(value.toPrecision(5)));

function Grid({ bounds, step, scale }: { bounds: Bounds; step: number; scale: number }) {
  const { left, right, top, bottom } = bounds;
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const spacing = step * scale;
  const divisions = spacing >= 50 ? 5 : 2;
  const interval = spacing / divisions;
  const minor: string[] = [];
  const major: string[] = [];
  const labels: React.ReactNode[] = [];
  const nx = Math.floor((right - cx) / interval);
  const ny = Math.floor((cy - top) / interval);
  for (let i = -nx; i <= nx; i++) {
    const x = cx + i * interval;
    if (i % divisions) {
      minor.push(`M${x} ${top}V${bottom}`);
      continue;
    }
    if (i) major.push(`M${x} ${top}V${bottom + 4}`);
    labels.push(
      <text key={`x${i}`} x={x} y={bottom + 16}>
        {tick((i * step) / divisions)}
      </text>
    );
  }
  for (let i = -ny; i <= ny; i++) {
    const y = cy - i * interval;
    if (i % divisions) {
      minor.push(`M${left} ${y}H${right}`);
      continue;
    }
    if (i) major.push(`M${left - 4} ${y}H${right}`);
    labels.push(
      <text key={`y${i}`} x={left - 7} y={y + 3.5} textAnchor="end">
        {tick((i * step) / divisions)}
      </text>
    );
  }
  return (
    <g className="jx-map-grid" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth={1}>
        <path d={minor.join(' ')} opacity={0.09} />
        <path d={major.join(' ')} opacity={0.25} />
        <rect x={left} y={top} width={right - left} height={bottom - top} opacity={0.38} />
        <path
          className="jx-map-axis"
          d={`M${left} ${cy}H${right}M${cx} ${bottom}V${top}`}
          strokeDasharray="5 4"
          opacity={0.78}
        />
      </g>
      {labels}
      <g className="jx-map-axis">
        <path d={`M${right} ${cy}l-6 -3v6ZM${cx} ${top}l-3 6h6Z`} />
        <text x={right + 12} y={cy + 3.5}>
          +X
        </text>
        <text x={cx} y={top - 5}>
          +Y
        </text>
      </g>
    </g>
  );
}

export function StageCanvas({ positions, colors, lang = 'zh' }: StageCanvasProps) {
  const zh = lang === 'zh';
  const container = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(420);
  React.useLayoutEffect(() => {
    if (!container.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry?.contentRect.width) setWidth(Math.max(218, Math.floor(entry.contentRect.width)));
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  const title = zh ? '俯视站位' : 'Overhead blocking';
  const entries = Object.entries(positions);
  const valid = entries.filter(([, p]) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const height = clamp(Math.round(width * 0.51) + Math.max(0, valid.length - 4) * 10, 222, 320);
  const wideTicks = valid.some(([, p]) => Math.max(Math.abs(p.x), Math.abs(p.y)) >= 1000);
  const bounds = { left: wideTicks ? 50 : 37, right: width - 23, top: 17, bottom: height - 23 };
  const cx = (bounds.left + bounds.right) / 2;
  const cy = (bounds.top + bounds.bottom) / 2;
  // One shared scale preserves distance and bearing. +Y is upstage; angles turn clockwise from +Y.
  const scale = Math.min(
    (cx - bounds.left - markerRadius - 3) / Math.max(1.6, ...valid.map(([, p]) => Math.abs(p.x))),
    (cy - bounds.top - markerRadius - 3) / Math.max(1, ...valid.map(([, p]) => Math.abs(p.y)))
  );
  const step = gridStep(scale, Math.min(cx - bounds.left, cy - bounds.top));
  const points = valid.map(([, pos]) => ({ x: cx + pos.x * scale, y: cy - pos.y * scale }));
  const labels: Label[] = [];
  const actors = valid.map(([name, pos], i) => {
    const point = points[i]!;
    const angle = Number.isFinite(pos.angle) ? ((pos.angle % 360) + 360) % 360 : null;
    const color = /^#[\da-f]{6}$/i.test(colors[name] ?? '') ? colors[name] : 'var(--jx-mint)';
    const pose = zh ? pos.pose : (poses[pos.pose] ?? pos.pose);
    const text = [name, pose].filter(Boolean).join(' · ');
    const coordinates = `X ${pos.x}  Y ${pos.y}  Z ${pos.z} m${angle === null ? '' : ` · ${angle}°`}`;
    const detail = `${text} · ${coordinates}`;
    const length = [...text].reduce(
      (sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 12.5 : /[A-ZMW]/.test(ch) ? 9 : 7),
      20
    );
    const label = placeLabel(point, length, bounds, points, labels);
    return {
      ...point,
      name,
      text,
      coordinates,
      detail,
      color,
      angle,
      label,
      seated: /坐|seated|sitting/i.test(pos.pose)
    };
  });
  const overflow = actors.filter((a) => !a.label);
  return (
    <div ref={container} className="jx-stage jx-stage-map" role="group" aria-label={title}>
      {!!actors.length && (
        <>
          <div className="jx-map-heading">
            <strong>
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 20 20"
                stroke="currentColor"
                strokeWidth={1.5}
                fill="none"
                strokeLinejoin="round"
              >
                <path d="M2 7V2h5m6 0h5v5m0 6v5h-5m-6 0H2v-5M10 5l4 9-4-2-4 2z" />
              </svg>
              {title}
            </strong>
            <span>{zh ? `主格 ${tick(step)} 米` : `${tick(step)} m grid`}</span>
          </div>
          <svg
            className="jx-map-plot"
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={actors.map((a) => a.detail).join('; ')}
          >
            <Grid bounds={bounds} step={step} scale={scale} />
            {actors.map(
              ({ name, x, y, label }) =>
                label && <line key={name} className="jx-map-link" x1={x} y1={y} x2={label.x} y2={label.y} />
            )}
            {actors.map(({ name, x, y, angle, color, detail, seated }) => (
              <g key={name} transform={`translate(${x} ${y})`} fill={color}>
                <title>{detail}</title>
                <circle r={15} fillOpacity={0.16} stroke={color} strokeOpacity={0.68} />
                <g transform={`rotate(${angle ?? 0})`} stroke="var(--jx-white)" strokeWidth={1.25}>
                  {seated && <rect x={-11} y={-9} width={22} height={20} rx={4} fill="none" strokeDasharray="4 2" />}
                  <ellipse rx={10} ry={5} cy={2} />
                  <circle r={6} stroke="var(--jx-night)" strokeWidth={1.6} />
                  {angle !== null && (
                    <path
                      d="M0 -20 6 -9 0 -11 -6 -9Z"
                      fill="var(--jx-gold)"
                      stroke="var(--jx-night)"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              </g>
            ))}
            {actors.map(
              ({ name, label, color, detail, text }) =>
                label && (
                  <g key={name} transform={`translate(${label.x} ${label.y})`}>
                    <title>{detail}</title>
                    <rect
                      x={-label.width / 2}
                      y={-labelHeight / 2}
                      width={label.width}
                      height={labelHeight}
                      rx={4}
                      fill="var(--jx-white)"
                    />
                    <rect x={-label.width / 2 + 3} y={-8} width={4} height={16} rx={2} fill={color} />
                    <text className="jx-map-name" x={2} y={4}>
                      {text}
                    </text>
                  </g>
                )
            )}
          </svg>
          {!!overflow.length && (
            <div className="jx-map-key">
              {overflow.map(({ name, color, detail }) => (
                <span key={name}>
                  <i style={{ backgroundColor: color }} aria-hidden="true" />
                  {detail}
                </span>
              ))}
            </div>
          )}
          <details className="jx-map-coords">
            <summary>
              <span>
                {zh ? '人物坐标' : 'Coordinates'} · {actors.length}
              </span>
              <span className="jx-map-facing">
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                  <path d="M6 0 12 12 6 9 0 12Z" />
                </svg>
                {zh ? '箭头表示面向' : 'Arrows show facing'}
              </span>
            </summary>
            <dl>
              {actors.map(({ name, color, text, coordinates }) => (
                <div key={name}>
                  <dt>
                    <i style={{ backgroundColor: color }} aria-hidden="true" />
                    {text}
                  </dt>
                  <dd>{coordinates}</dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
      {!entries.length && (
        <div className="jx-map-note">{zh ? '本段无人物站位（空镜或仅声）' : 'No on-screen actors in this shot.'}</div>
      )}
      {valid.length !== entries.length && (
        <div className="jx-map-note">{zh ? '部分坐标无效，未标绘。' : 'Invalid positions are not plotted.'}</div>
      )}
    </div>
  );
}

export const STAGE_CSS = `
.jx-root .jx-stage.jx-stage-map { height:auto; flex:none; min-width:0; width:100%; position:relative; border-radius:9px; border:1px solid var(--jx-rule); overflow:hidden; background:var(--jx-night); color:var(--jx-white); font-variant-numeric:tabular-nums; }
.jx-map-heading,.jx-map-key,.jx-map-note { padding:8px 11px; display:flex; align-items:center; gap:5px 9px; flex-wrap:wrap; font-size:12px; }
.jx-map-heading,.jx-map-coords dl>div { justify-content:space-between; }
.jx-map-heading strong,.jx-map-facing { display:inline-flex; align-items:center; gap:5px; }
.jx-map-heading strong { font-size:13px; font-weight:650; }
.jx-map-heading svg,.jx-map-heading span,.jx-map-axis,.jx-map-coords summary { color:var(--jx-mint); }
.jx-map-plot { display:block; width:100%; height:auto; text-anchor:middle; fill:currentColor; background:color-mix(in srgb,var(--jx-blue) 9%,var(--jx-night)); }
.jx-map-grid { font-size:10.5px; font-weight:500; font-variant-numeric:tabular-nums; color:color-mix(in srgb,var(--jx-white) 78%,var(--jx-mint)); }
.jx-map-axis { fill:currentColor; font-weight:700; }
.jx-map-link { stroke:var(--jx-white); stroke-width:1.2; opacity:.75; }
.jx-map-name { fill:var(--jx-night); font-size:12px; font-weight:650; }
.jx-map-key,.jx-map-coords dl { margin:0; padding:6px 10px; font-size:11.5px; color:var(--jx-white); }
.jx-map-coords summary { font-size:12px; padding:7px 10px; }
.jx-map-coords summary:focus-visible { outline:2px solid var(--jx-mint); outline-offset:-3px; }
.jx-map-facing { float:right; color:var(--jx-white); font-size:11.5px; }
.jx-map-facing svg { color:var(--jx-gold); }
.jx-map-coords summary::after { content:''; display:block; clear:both; }
.jx-map-coords dl>div { display:flex; flex-wrap:wrap; align-items:center; gap:1px 8px; border-top:1px solid color-mix(in srgb,var(--jx-white) 16%,transparent); padding:5px 0; }
.jx-map-coords dd { margin:0; white-space:pre-wrap; }
.jx-map-key i,.jx-map-coords i { display:inline-block; width:9px; height:9px; margin-inline-end:6px; border-radius:50%; border:1px solid var(--jx-white); }
.jx-map-note { justify-content:center; min-height:72px; }
`;
