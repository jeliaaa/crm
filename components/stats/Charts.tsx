// Small server-rendered chart kit for the Statistics views. Plain HTML/SVG, so
// there's no chart library to ship; hover and keyboard tooltips are CSS only.
// Every chart carries a "Show table" with the same numbers.

export const BLUE = '#257de0';
export const ORANGE = '#f47230';

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

export function formatPercent(n: number): string {
  return `${n.toFixed(n > 0 && n < 10 ? 1 : 0)}%`;
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (!s) return '0s';
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s < 60) return `${s}s`;
  return s % 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s / 60}m`;
}

export function Card({
  title,
  hint,
  className = '',
  children,
}: {
  title: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`bg-white rounded-xl p-5 shadow-sm border border-slate-100 min-w-0 ${className}`}>
      <h3 className="font-semibold text-slate-900">{title}</h3>
      {hint && <p className="text-xs text-slate-500 mt-0.5">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white rounded-xl p-4 shadow-sm border border-slate-100">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-2xl font-bold text-slate-900 mt-1">{value}</p>
      {sub && <p className="text-[11px] text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}

export function TableView({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer select-none text-xs text-indigo-600 hover:underline">
        Show table
      </summary>
      <div className="mt-2 max-h-64 overflow-auto">
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-slate-100">
              {head.map((h, i) => (
                <th key={h} className={`py-1 pr-3 font-medium text-slate-500 ${i ? 'text-right' : 'text-left'}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-slate-50">
                {r.map((v, j) => (
                  <td key={j} className={`py-1 pr-3 text-slate-700 ${j ? 'text-right' : 'text-left'}`}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-4 mb-3">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5 text-xs text-slate-600">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

// Tooltips near the chart's edges hang inward so they can't be clipped.
function tooltipSide(i: number, n: number): string {
  if (i < n / 4) return 'left-0';
  if (i >= (n * 3) / 4) return 'right-0';
  return 'left-1/2 -translate-x-1/2';
}

function Tooltip({ i, n, lines }: { i: number; n: number; lines: string[] }) {
  return (
    <div
      className={`pointer-events-none absolute top-0 z-10 hidden group-hover:block group-focus:block whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] text-white shadow-lg ${tooltipSide(i, n)}`}
    >
      {lines.map((l, k) => (
        <p key={k} className={k ? 'text-slate-300' : 'font-semibold'}>
          {l}
        </p>
      ))}
    </div>
  );
}

// Round the axis top up to 1, 2 or 5 × a power of ten.
function niceMax(max: number): number {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return ([1, 2, 5, 10].find((m) => m * p >= max) as number) * p;
}

function YAxis({ max, format }: { max: number; format: (n: number) => string }) {
  return (
    <div className="flex h-44 flex-col justify-between items-end text-[10px] text-slate-400 tabular-nums w-10 shrink-0">
      {[max, max / 2, 0].map((v, i) => (
        <span key={i} className={i === 0 ? '-translate-y-1.5' : i === 2 ? 'translate-y-1.5' : ''}>
          {format(v)}
        </span>
      ))}
    </div>
  );
}

function Gridlines() {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
      <div className="border-t border-slate-100" />
      <div className="border-t border-slate-100" />
      <div className="border-t border-slate-300" />
    </div>
  );
}

// At most ~8 x labels, however many points there are.
function XLabels({ labels }: { labels: string[] }) {
  const every = Math.ceil(labels.length / 8);
  return (
    <div className="flex pl-12 mt-1.5">
      {labels.map((l, i) => (
        <div key={i} className="flex-1 min-w-0 relative h-4">
          {i % every === 0 && (
            <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-slate-400">
              {l}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

export type Column = { label: string; values: number[]; tooltip: string[] };

// Vertical bars; several `colors` stack the values bottom-up.
export function ColumnChart({
  data,
  colors = [BLUE],
  format = formatNumber,
  max,
}: {
  data: Column[];
  colors?: string[];
  format?: (n: number) => string;
  max?: number;
}) {
  const top = max ?? niceMax(data.reduce((m, d) => Math.max(m, d.values.reduce((s, v) => s + v, 0)), 0));
  return (
    <div>
      <div className="flex gap-2">
        <YAxis max={top} format={format} />
        <div className="relative flex-1 h-44 min-w-0">
          <Gridlines />
          <div className="relative flex h-full items-stretch">
            {data.map((d, i) => (
              <div
                key={i}
                tabIndex={0}
                aria-label={d.tooltip.join(', ')}
                className="group relative flex-1 min-w-0 flex flex-col-reverse items-center gap-0.5 px-px hover:bg-slate-500/5 focus:bg-slate-500/5 outline-none"
              >
                {d.values.map((v, k) => {
                  const last = d.values.slice(k + 1).every((x) => !x);
                  return v > 0 ? (
                    <div
                      key={k}
                      className={`w-full max-w-[28px] ${last ? 'rounded-t' : ''}`}
                      style={{ height: `${(v / top) * 100}%`, background: colors[k], minHeight: 1 }}
                    />
                  ) : null;
                })}
                <Tooltip i={i} n={data.length} lines={d.tooltip} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <XLabels labels={data.map((d) => d.label)} />
    </div>
  );
}

export function LineChart({
  data,
  color = BLUE,
  format = formatNumber,
  max,
}: {
  data: { label: string; value: number | null; tooltip: string[] }[];
  color?: string;
  format?: (n: number) => string;
  max?: number;
}) {
  const top = max ?? niceMax(data.reduce((m, d) => Math.max(m, d.value ?? 0), 0));
  const x = (i: number) => ((i + 0.5) / data.length) * 100;
  // A period with no calls has no rate: leave a gap, not a drop to zero.
  let path = '';
  let pen = false;
  data.forEach((d, i) => {
    if (d.value === null) {
      pen = false;
      return;
    }
    path += `${pen ? 'L' : 'M'}${x(i)},${100 - (d.value / top) * 100} `;
    pen = true;
  });
  return (
    <div>
      <div className="flex gap-2">
        <YAxis max={top} format={format} />
        <div className="relative flex-1 h-44 min-w-0">
          <Gridlines />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full overflow-visible">
            <path
              d={path}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="absolute inset-0 flex">
            {data.map((d, i) => (
              <div
                key={i}
                tabIndex={0}
                aria-label={d.tooltip.join(', ')}
                className="group relative flex-1 min-w-0 outline-none"
              >
                {d.value !== null && (
                  <span
                    className="absolute left-1/2 -translate-x-1/2 translate-y-1/2 w-2 h-2 rounded-full ring-2 ring-white group-hover:w-3 group-hover:h-3 group-focus:w-3 group-focus:h-3"
                    style={{ bottom: `${(d.value / top) * 100}%`, background: color }}
                  />
                )}
                <Tooltip i={i} n={data.length} lines={d.tooltip} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <XLabels labels={data.map((d) => d.label)} />
    </div>
  );
}

// Horizontal bars with the value written at the end of each row.
export function BarList({
  data,
  color = BLUE,
  max,
}: {
  data: { label: string; value: number; display: string; note?: string }[];
  color?: string;
  max?: number;
}) {
  const top = max ?? data.reduce((m, d) => Math.max(m, d.value), 0);
  if (!data.length) return <Empty />;
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li key={d.label} title={`${d.label}: ${d.display}${d.note ? ` · ${d.note}` : ''}`}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="text-slate-700 min-w-0 break-words">{d.label}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-semibold text-slate-900">{d.display}</span>
              {d.note && <span className="text-slate-400 ml-1.5">{d.note}</span>}
            </span>
          </div>
          <div className="mt-1 h-2">
            <div
              className="h-full rounded-r"
              style={{ width: `${top ? (d.value / top) * 100 : 0}%`, minWidth: d.value ? 2 : 0, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Empty() {
  return <p className="text-sm text-slate-400">No data for this period.</p>;
}
