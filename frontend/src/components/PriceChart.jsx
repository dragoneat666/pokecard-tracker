// components/PriceChart.jsx — A card's price over time
//
// history: one row a day, oldest first ({ day: 'YYYY-MM-DD', market_price,
// reverse_holo_price }, prices as text or null), from GET /api/cards/:id.
// Draws the market price, plus the reverse holo / 1st edition price when
// reverseLabel is given and there is one. The range buttons pick how far
// back from today it shows. Pointing at (or tapping) the chart reads out
// that day's prices; otherwise the readout shows the latest.
//
// Drawn as plain SVG (no chart library: the phone app carries every
// library, and this needs only lines and a few labels).

import { useMemo, useState } from 'react';
import { useCanvasWidth } from './grading/canvasTools.js';

export const RANGES = [
  { key: '7d', label: '7 days', days: 7 },
  { key: '1m', label: '1 month', days: 30 },
  { key: '3m', label: '3 months', days: 91 },
  { key: '6m', label: '6 months', days: 182 },
  { key: '1y', label: '1 year', days: 365 },
  { key: 'all', label: 'All time', days: null },
];

const DAY = 86400000;
const HEIGHT = 220;
const PAD = { left: 64, right: 12, top: 12, bottom: 28 };
// blue and pink: easy to tell apart (the holo purple is too near the blue)
const COLORS = { market: 'var(--accent)', reverse: 'var(--rarity-special)' };

const num = (v) => (v === null || v === undefined || v === '' ? null : parseFloat(v));
const money = (v) => (v === null ? '—' : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const dayText = (t, opts) => new Date(t).toLocaleDateString(undefined, { timeZone: 'UTC', ...opts });

// a round step for about `count` gridlines over span (1, 2, 2.5 or 5 x 10^n)
function niceStep(span, count) {
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

export default function PriceChart({ history, reverseLabel }) {
  const [range, setRange] = useState('3m');
  const [hover, setHover] = useState(null);
  const [wrapRef, width] = useCanvasWidth();

  const all = useMemo(() => (history || []).map(r => {
    const [y, m, d] = r.day.split('-').map(Number);
    return { t: Date.UTC(y, m - 1, d), market: num(r.market_price), reverse: num(r.reverse_holo_price) };
  }), [history]);
  const series = ['market', ...(reverseLabel && all.some(p => p.reverse !== null) ? ['reverse'] : [])];
  const names = { market: 'Market', reverse: reverseLabel };

  // today (UTC, to match the days) back the range's number of days
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = RANGES.find(r => r.key === range).days;
  const from = days === null ? -Infinity : today - (days - 1) * DAY;
  const pts = all.filter(p => p.t >= from);

  const values = pts.flatMap(p => series.map(k => p[k])).filter(v => v !== null);
  const W = Math.max(width, 200);
  const innerW = W - PAD.left - PAD.right, innerH = HEIGHT - PAD.top - PAD.bottom;

  let chart = null;
  if (values.length) {
    let lo = Math.min(...values), hi = Math.max(...values);
    if (hi - lo < Math.max(hi * 0.02, 0.02)) { const mid = (hi + lo) / 2, half = Math.max(mid * 0.02, 0.05); lo = mid - half; hi = mid + half; }
    const step = niceStep(hi - lo, 4);
    lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
    const t0 = days === null ? pts[0].t : from, t1 = Math.max(today, pts[pts.length - 1].t);
    const x = (t) => PAD.left + (t1 === t0 ? innerW / 2 : ((t - t0) / (t1 - t0)) * innerW);
    const y = (v) => PAD.top + innerH - ((v - lo) / (hi - lo)) * innerH;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
    const decimals = step < 1 ? 2 : 0;
    // date labels: about one per 110 px, evenly spaced in time
    const n = Math.max(2, Math.min(6, Math.floor(innerW / 110) + 1));
    const long = t1 - t0 > 200 * DAY;
    const dates = Array.from({ length: n }, (_, i) => t0 + ((t1 - t0) * i) / (n - 1));
    // each series as line pieces, broken where a day has no price
    const lines = series.map(k => {
      let d = '', open = false;
      const dots = [];
      pts.forEach((p, i) => {
        if (p[k] === null) { open = false; return; }
        d += `${open ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[k]).toFixed(1)}`;
        const alone = !open && (i === pts.length - 1 || pts[i + 1][k] === null);
        if (alone) dots.push(p);
        open = true;
      });
      return { k, d, dots };
    });
    chart = { x, y, ticks, decimals, dates, long, lines };
  }

  // the readout: the pointed-at day, else the latest day in the range
  const shown = hover !== null && pts[hover] ? pts[hover] : pts[pts.length - 1];
  const first = pts.find(p => p.market !== null), last = [...pts].reverse().find(p => p.market !== null);
  const change = first && last && first !== last ? last.market - first.market : null;

  const pointAt = (e) => {
    if (!chart || !pts.length) return;
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(chart.x(p.t) - px) < Math.abs(chart.x(pts[best].t) - px)) best = i; });
    setHover(best);
  };

  return (
    <div style={{ display: 'grid', gap: 'var(--space-3)' }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {RANGES.map(r => (
          <button key={r.key} className={`btn btn-sm ${range === r.key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => { setRange(r.key); setHover(null); }}>{r.label}</button>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 'var(--space-4)', flexWrap: 'wrap', alignItems: 'baseline', minHeight: 24 }}>
        {shown ? (
          <>
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{dayText(shown.t, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
            {series.map(k => (
              <span key={k} style={{ display: 'inline-flex', gap: 6, alignItems: 'baseline' }}>
                <span style={{ width: 10, height: 10, borderRadius: 2, background: COLORS[k], display: 'inline-block' }} />
                <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>{names[k]}</span>
                <b style={{ fontFamily: 'var(--font-display)' }}>{money(shown[k])}</b>
              </span>
            ))}
            {change !== null && hover === null && (
              <span style={{ fontSize: '0.85rem', color: change > 0 ? 'var(--success)' : change < 0 ? 'var(--danger)' : 'var(--text-secondary)' }}>
                {change > 0 ? '+' : change < 0 ? '−' : ''}{money(Math.abs(change))}
                {first.market > 0 ? ` (${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs((change / first.market) * 100).toFixed(1)}%)` : ''}
                {' '}since {dayText(first.t, { month: 'short', day: 'numeric' })}
              </span>
            )}
          </>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>
            {all.length ? `No prices in the last ${RANGES.find(r => r.key === range).label}.` : 'No prices saved for this card yet.'}
          </span>
        )}
      </div>

      <div ref={wrapRef} style={{ width: '100%' }}>
        {chart && width > 0 && (
          <svg width={W} height={HEIGHT} style={{ display: 'block', touchAction: 'pan-y', userSelect: 'none' }}
            onPointerMove={pointAt} onPointerDown={pointAt}
            onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}>
            {chart.ticks.map(v => (
              <g key={v}>
                <line x1={PAD.left} x2={W - PAD.right} y1={chart.y(v)} y2={chart.y(v)} stroke="var(--border)" strokeWidth="1" />
                <text x={PAD.left - 8} y={chart.y(v) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)">
                  ${v.toLocaleString('en-US', { minimumFractionDigits: chart.decimals, maximumFractionDigits: chart.decimals })}
                </text>
              </g>
            ))}
            {chart.dates.map((t, i) => (
              <text key={i} x={chart.x(t)} y={HEIGHT - 8} fontSize="11" fill="var(--text-muted)"
                textAnchor={i === 0 ? 'start' : i === chart.dates.length - 1 ? 'end' : 'middle'}>
                {dayText(t, chart.long ? { month: 'short', year: '2-digit' } : { month: 'short', day: 'numeric' })}
              </text>
            ))}
            {chart.lines.map(({ k, d, dots }) => (
              <g key={k}>
                <path d={d} fill="none" stroke={COLORS[k]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                {dots.map(p => <circle key={p.t} cx={chart.x(p.t)} cy={chart.y(p[k])} r="3" fill={COLORS[k]} />)}
              </g>
            ))}
            {hover !== null && pts[hover] && (
              <g>
                <line x1={chart.x(pts[hover].t)} x2={chart.x(pts[hover].t)} y1={PAD.top} y2={PAD.top + HEIGHT - PAD.top - PAD.bottom}
                  stroke="var(--text-muted)" strokeWidth="1" strokeDasharray="3 3" />
                {series.map(k => pts[hover][k] !== null && (
                  <circle key={k} cx={chart.x(pts[hover].t)} cy={chart.y(pts[hover][k])} r="4" fill={COLORS[k]} stroke="var(--bg-surface)" strokeWidth="2" />
                ))}
              </g>
            )}
          </svg>
        )}
      </div>
    </div>
  );
}
