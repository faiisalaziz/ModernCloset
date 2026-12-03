// A small line chart in plain SVG (server-rendered, no chart library). Hover a day for its value.
import { formatYmd } from '@/lib/ist';
import styles from '../inventory/inventory.module.css';

type Point = { day: string; value: number };

const W = 720;
const H = 220;
const PAD = { top: 12, right: 12, bottom: 26, left: 64 };

/** Round axis maximum: 1, 2, 2.5 or 5 × a power of ten. */
function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v)!;
}

export function LineChart({ points, format, label }: { points: Point[]; format: (v: number) => string; label: string }) {
  if (points.length === 0) return null;
  const max = niceMax(Math.max(...points.map((p) => p.value)));
  const min = Math.min(0, ...points.map((p) => p.value)); // net sales can dip below zero on a refund-heavy day
  const lo = min < 0 ? -niceMax(-min) : 0;
  const iw = W - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v: number) => PAD.top + ih - ((v - lo) / (max - lo)) * ih;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => lo + (max - lo) * t);
  const every = Math.max(1, Math.ceil(points.length / 7));
  const slot = iw / Math.max(1, points.length - 1);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={styles.chart} role="img" aria-label={label}>
      <title>{label}</title>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? styles.chartZero : styles.chartGrid} />
          <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
            {format(t)}
          </text>
        </g>
      ))}
      {points.map((p, i) =>
        i % every === 0 || i === points.length - 1 ? (
          <text key={p.day} x={x(i)} y={H - 6} textAnchor="middle">
            {formatYmd(p.day, { day: 'numeric', month: 'short' })}
          </text>
        ) : null,
      )}
      <path d={area} className={styles.chartArea} />
      <path d={line} className={styles.chartLine} />
      {points.map((p, i) => {
        const tip = `${formatYmd(p.day, { day: 'numeric', month: 'short' })}: ${format(p.value)}`;
        const tw = tip.length * 6.4 + 16;
        const tx = Math.min(Math.max(x(i) - tw / 2, PAD.left), W - PAD.right - tw);
        const ty = Math.max(y(p.value) - 34, 0);
        return (
          <g key={p.day}>
            <rect x={x(i) - slot / 2} y={PAD.top} width={Math.max(slot, 4)} height={ih} className={styles.chartHit}>
              <title>{tip}</title>
            </rect>
            <g className={styles.chartTip}>
              <rect x={tx} y={ty} width={tw} height={22} rx={6} />
              <text x={tx + tw / 2} y={ty + 15} textAnchor="middle">
                {tip}
              </text>
              <circle cx={x(i)} cy={y(p.value)} r={4} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
