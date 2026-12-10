// Small hand-drawn SVG charts for the returns dashboard (no chart library: the app ships offline as a PWA and these are tiny).
// Every chart carries an aria-label with its numbers, draws itself in with CSS (styles.css .dash-*), and honours reduced motion
// through the global rule there.
import { useId } from 'react';
import { nf } from '../../utils/format';

/** Area + line trend. `tone="light"` is the white-on-gradient variant used inside the dashboard hero. */
export function TrendArea({ points, label, tone = 'brand', height = 150, xLabels = 'ends' }: {
  points: { label: string; value: number }[]; label: string; tone?: 'brand' | 'light'; height?: number; xLabels?: 'ends' | 'all';
}) {
  const gid = useId().replace(/:/g, '');
  if (points.length < 2) return null;
  const W = 320; const H = height; const padT = tone === 'light' ? 18 : 22; const padB = xLabels === 'all' || tone !== 'light' ? 22 : 6; const padX = 8;
  const max = Math.max(1, ...points.map((p) => Math.max(0, p.value)));
  const step = (W - padX * 2) / (points.length - 1);
  const xy = points.map((p, i) => [padX + i * step, padT + (1 - Math.max(0, p.value) / max) * (H - padT - padB)] as const);
  const line = xy.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1)).join(' ');
  const area = line + ` L ${xy[xy.length - 1]![0].toFixed(1)} ${H - padB} L ${xy[0]![0].toFixed(1)} ${H - padB} Z`;
  const maxI = points.findIndex((p) => p.value === max);
  const stroke = tone === 'light' ? '#fff' : 'var(--green)';
  const showX = (i: number) => xLabels === 'all' ? (points.length <= 7 || i % 2 === 0 || i === points.length - 1) : (i === 0 || i === points.length - 1 || i === maxI);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={label + ': ' + points.map((p) => p.label + ' ' + nf(p.value)).join(', ')} className={'dash-trend dash-trend--' + tone} style={{ display: 'block', overflow: 'visible' }}>
      <defs>
        <linearGradient id={'g' + gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={tone === 'light' ? '#fff' : 'var(--green-bright)'} stopOpacity={tone === 'light' ? 0.42 : 0.38} />
          <stop offset="100%" stopColor={tone === 'light' ? '#fff' : 'var(--green-bright)'} stopOpacity="0" />
        </linearGradient>
      </defs>
      {tone !== 'light' && [0.25, 0.5, 0.75].map((k) => <line key={k} x1={padX} x2={W - padX} y1={padT + k * (H - padT - padB)} y2={padT + k * (H - padT - padB)} stroke="currentColor" opacity=".08" />)}
      <path d={area} fill={`url(#g${gid})`} className="dash-trend-area" />
      <path d={line} fill="none" stroke={stroke} strokeWidth={tone === 'light' ? 2.2 : 2.6} strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="dash-trend-line" />
      {maxI >= 0 && max > 0 && (
        <g className="dash-trend-peak">
          <circle cx={xy[maxI]![0]} cy={xy[maxI]![1]} r={4.5} fill={tone === 'light' ? '#fff' : 'var(--bg-card)'} stroke={stroke} strokeWidth={2.4} />
          <text x={Math.min(W - 24, Math.max(24, xy[maxI]![0]))} y={xy[maxI]![1] - 9} fontSize={11} fontWeight={800} textAnchor="middle" fill={tone === 'light' ? '#fff' : 'currentColor'}>{nf(max)}</text>
        </g>
      )}
      {(xLabels === 'all' || tone !== 'light') && points.map((p, i) => showX(i) ? (
        <text key={i} x={xy[i]![0]} y={H - 6} fontSize={10.5} textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'} fill={tone === 'light' ? '#fff' : 'currentColor'} opacity={0.7}>{p.label}</text>
      ) : null)}
    </svg>
  );
}

/** Donut of shares with the total in the middle; the legend is rendered by the caller (it carries the labels/values as text). */
export function Donut({ items, center, sub, label }: { items: { key: string; value: number; color: string }[]; center: string; sub: string; label: string }) {
  const total = items.reduce((s, x) => s + Math.max(0, x.value), 0);
  const R = 42; const C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <svg viewBox="0 0 120 120" width="132" height="132" role="img" aria-label={label} className="dash-donut" style={{ flex: 'none' }}>
      <circle cx="60" cy="60" r={R} fill="none" stroke="currentColor" strokeOpacity=".08" strokeWidth="15" />
      {total > 0 && items.map((x, i) => {
        const len = (Math.max(0, x.value) / total) * C;
        const seg = <circle key={x.key} cx="60" cy="60" r={R} fill="none" stroke={x.color} strokeWidth="15" strokeDasharray={`${Math.max(0, len - 1.2)} ${C}`} strokeDashoffset={-acc} transform="rotate(-90 60 60)" className="dash-donut-seg" style={{ animationDelay: i * 70 + 'ms' }} />;
        acc += len;
        return seg;
      })}
      <text x="60" y="58" textAnchor="middle" fontSize="17" fontWeight="800" fill="currentColor">{center}</text>
      <text x="60" y="74" textAnchor="middle" fontSize="9.5" fill="currentColor" opacity=".65">{sub}</text>
    </svg>
  );
}

const WK_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

/** Seven columns จ → อา; the busiest day is solid, the rest faded. */
export function WeekdayBars({ days }: { days: { dow: number; label: string; count: number }[] }) {
  const order = [1, 2, 3, 4, 5, 6, 0].map((d) => days.find((x) => x.dow === d)!).filter(Boolean);
  const max = Math.max(1, ...order.map((d) => d.count));
  return (
    <div className="dash-wk" role="img" aria-label={'จำนวนครั้งที่คืนแยกตามวัน: ' + order.map((d) => d.label + ' ' + d.count).join(', ')}>
      {order.map((d, i) => (
        <div key={d.dow} className="dash-wk-col" data-peak={d.count === max && d.count > 0 ? '1' : '0'}>
          <span className="dash-wk-n">{d.count > 0 ? nf(d.count) : ''}</span>
          <span className="dash-wk-bar"><span style={{ height: Math.max(d.count > 0 ? 6 : 2, (d.count / max) * 100) + '%', animationDelay: i * 45 + 'ms' }} /></span>
          <span className="dash-wk-l">{WK_SHORT[d.dow]}</span>
        </div>
      ))}
    </div>
  );
}
