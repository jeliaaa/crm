import Link from 'next/link';
import { getCallStats, RANGES, type CallStats, type RangeKey, type Segment } from '@/lib/callStats';
import { INTEREST_LEVELS } from '@/lib/interest';
import {
  BarList,
  BLUE,
  Card,
  ColumnChart,
  Empty,
  formatDuration,
  formatNumber,
  formatPercent,
  Legend,
  LineChart,
  ORANGE,
  TableView,
  Tile,
} from './Charts';

// Below this many, a percentage says more about luck than about the group.
const MIN_SAMPLE = 30;
// Groups smaller than this are left out of the ranked bars (the tables keep them).
const MIN_CHARTED = 10;

// The full statistics board, shared by /statistics and the panel on /calls.
export default async function StatisticsView({ range, basePath }: { range: RangeKey; basePath: string }) {
  let stats: CallStats;
  try {
    stats = await getCallStats(range);
  } catch (e) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-red-700 text-sm">
        Could not load statistics: {e instanceof Error ? e.message : 'unknown error'}
      </div>
    );
  }

  const { totals: t } = stats;
  const logStart = stats.logStart
    ? new Date(stats.logStart).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'Asia/Tbilisi',
      })
    : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {RANGES.map((r) => (
          <Link
            key={r.key}
            href={r.key === 'all' ? basePath : `${basePath}?range=${r.key}`}
            scroll={false}
            className={`px-3 py-1.5 rounded-lg text-sm border ${
              r.key === range
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {r.label}
          </Link>
        ))}
        {logStart && <span className="text-xs text-slate-400">Phone log starts {logStart} · Tbilisi time</span>}
      </div>

      {t.contacted === 0 && t.calls === 0 ? (
        <div className="bg-white rounded-xl border border-slate-100 p-12 text-center text-slate-400">
          No calls in this period.
        </div>
      ) : (
        <Board stats={stats} range={range} />
      )}
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="text-lg font-bold text-slate-900 pt-4">{children}</h2>;
}

function best<T>(items: T[], value: (x: T) => number): T | undefined {
  return items.reduce<T | undefined>((top, x) => (!top || value(x) > value(top) ? x : top), undefined);
}

// Plain-language findings, only from groups big enough to mean something.
function insights(s: CallStats): string[] {
  const out: string[] = [];
  const categories = s.byCategory.filter((c) => c.contacts >= MIN_SAMPLE);
  if (categories.length >= 2) {
    const talker = best(categories.filter((c) => c.talkCalls >= MIN_SAMPLE), (c) => c.avgTalk);
    if (talker)
      out.push(`Longest conversations: ${talker.name}, ${formatDuration(talker.avgTalk)} on average over ${formatNumber(talker.talkCalls)} conversations.`);
    const keen = best(categories.filter((c) => c.reached >= MIN_SAMPLE), (c) => c.interestRate);
    if (keen && keen.interested)
      out.push(`Most interested among categories with ${MIN_SAMPLE}+ reached: ${keen.name}, ${formatPercent(keen.interestRate)} (${keen.interested} of ${formatNumber(keen.reached)}).`);
    const buyer = best(categories, (c) => c.conversion);
    if (buyer && buyer.clients)
      out.push(
        `Best conversion: ${buyer.name}, ${formatPercent(buyer.conversion)} became clients (${buyer.clients} of ${formatNumber(buyer.contacts)}).` +
          (buyer.clientsNotCalled
            ? ` But ${buyer.clientsNotCalled} of those ${buyer.clients} have no call in the phone log, so the calls don't explain them.`
            : '')
      );
  }
  const hour = best(s.byHour.filter((h) => h.calls >= MIN_SAMPLE), (h) => h.answerRate);
  if (hour) out.push(`Calls placed at ${hour.label}:00–${hour.label}:59 are answered most often (${formatPercent(hour.answerRate)}).`);
  const day = best(s.byWeekday.filter((d) => d.calls >= MIN_SAMPLE), (d) => d.answerRate);
  if (day) out.push(`${day.label} is the best weekday for getting an answer (${formatPercent(day.answerRate)}).`);
  const short = s.byTalkTotal.slice(1, 3);
  const long = s.byTalkTotal.slice(3);
  const rate = (g: typeof short) => {
    const n = g.reduce((a, b) => a + b.contacts, 0);
    return { n, pct: n ? (g.reduce((a, b) => a + b.clients, 0) / n) * 100 : 0 };
  };
  if (rate(short).n >= MIN_SAMPLE && rate(long).n >= MIN_SAMPLE)
    out.push(
      `Contacts we talked with for a minute or more became clients ${formatPercent(rate(long).pct)} of the time, against ${formatPercent(rate(short).pct)} for under a minute.`
    );
  return out;
}

function SegmentTable({ title, rows }: { title: string; rows: Segment[] }) {
  const head = [
    title,
    'Contacts',
    'Calls',
    'Answer rate',
    'Avg talk',
    'Total talk',
    'Reached',
    'Interested',
    'Avg interest (0–5)',
    'Avg rating (1–5)',
    'Clients',
    'Converted',
    'Converted of reached',
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs whitespace-nowrap tabular-nums">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50">
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 font-medium text-slate-500 ${i ? 'text-right' : 'text-left'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-b border-slate-50 hover:bg-slate-50 text-right text-slate-700">
              <td className="px-3 py-2 text-left font-medium text-slate-900">
                {r.name}
                {r.contacts < MIN_SAMPLE && <span className="ml-1.5 text-[10px] text-slate-400">small sample</span>}
              </td>
              <td className="px-3 py-2">{formatNumber(r.contacts)}</td>
              <td className="px-3 py-2">{formatNumber(r.calls)}</td>
              <td className="px-3 py-2">{r.calls ? formatPercent(r.answerRate) : '—'}</td>
              <td className="px-3 py-2">{r.talkCalls ? formatDuration(r.avgTalk) : '—'}</td>
              <td className="px-3 py-2">{formatDuration(r.totalTalk)}</td>
              <td className="px-3 py-2">{formatPercent(r.reachRate)}</td>
              <td className="px-3 py-2">{formatPercent(r.interestRate)}</td>
              <td className="px-3 py-2">{r.avgInterest === null ? '—' : r.avgInterest.toFixed(1)}</td>
              <td className="px-3 py-2">{r.avgRating === null ? '—' : r.avgRating.toFixed(1)}</td>
              <td className="px-3 py-2">{formatNumber(r.clients)}</td>
              <td className="px-3 py-2 font-semibold text-slate-900">{formatPercent(r.conversion)}</td>
              <td className="px-3 py-2">{formatPercent(r.reachedConversion)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// The four questions asked of every segment, side by side.
function SegmentCharts({ rows }: { rows: Segment[] }) {
  const bars = (
    value: (r: Segment) => number,
    display: (n: number) => string,
    note: (r: Segment) => string,
    keep: (r: Segment) => boolean
  ) =>
    rows
      .filter(keep)
      .map((r) => ({ label: r.name, value: value(r), display: display(value(r)), note: note(r) }))
      .sort((a, b) => b.value - a.value);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Who talks longest" hint="Average length of a conversation">
        <BarList data={bars((r) => r.avgTalk, formatDuration, (r) => `${formatNumber(r.talkCalls)} talks`, (r) => r.talkCalls >= MIN_CHARTED)} />
      </Card>
      <Card title="Who picks up" hint="Share of our calls that were answered">
        <BarList data={bars((r) => r.answerRate, formatPercent, (r) => `${formatNumber(r.calls)} calls`, (r) => r.calls >= MIN_CHARTED)} />
      </Card>
      <Card title="Who is more interested" hint="Of those reached: interest 3+, follow-up, or client">
        <BarList data={bars((r) => r.interestRate, formatPercent, (r) => `${r.interested} of ${formatNumber(r.reached)}`, (r) => r.reached >= MIN_CHARTED)} />
      </Card>
      <Card title="Who becomes a client" hint="Share of contacted companies now marked Done">
        <BarList data={bars((r) => r.conversion, formatPercent, (r) => `${r.clients} of ${formatNumber(r.contacts)}`, (r) => r.contacts >= MIN_CHARTED)} />
      </Card>
    </div>
  );
}

function Board({ stats: s, range }: { stats: CallStats; range: RangeKey }) {
  const t = s.totals;
  const found = insights(s);
  const unit = s.trendUnit === 'week' ? 'Week of ' : '';

  const funnel = [
    { label: 'Contacted', value: t.contacted },
    { label: 'Reached (we spoke)', value: t.reached },
    { label: 'Interested', value: t.interested },
    { label: 'Became a client', value: t.clients },
  ];

  const maxHeatCalls = 5; // cells with fewer calls are too thin to colour

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
        <Tile label="Calls made" value={formatNumber(t.calls)} sub={`${formatNumber(t.callsPerDay)} per calling day (${t.activeDays} days)`} />
        <Tile label="Answer rate" value={formatPercent(t.answerRate)} sub={`${formatNumber(t.answered)} answered`} />
        <Tile label="Average talk time" value={formatDuration(t.avgTalk)} sub={`median ${formatDuration(t.medianTalk)}`} />
        <Tile label="Total time on the phone" value={formatDuration(t.totalTalk)} sub={`${formatNumber(t.connected)} conversations`} />
        <Tile label="Conversations over 1 minute" value={formatPercent(t.longCallShare)} sub={`longest ${formatDuration(t.longestTalk)}`} />
        <Tile label="Contacts reached" value={formatNumber(t.reached)} sub={`${formatPercent(t.reachRate)} of ${formatNumber(t.contacted)} contacted`} />
        <Tile label="Interested" value={formatNumber(t.interested)} sub="interest 3+, follow-up or client" />
        <Tile label="Clients" value={formatNumber(t.clients)} sub={`${formatPercent(t.conversion)} of contacted` + (t.clientsNotCalled ? ` · ${t.clientsNotCalled} with no logged call` : ` · ${formatPercent(t.reachedConversion)} of reached`)} />
      </div>

      {found.length > 0 && (
        <Card title="Key findings" hint={`Only groups with at least ${MIN_SAMPLE} contacts or calls are compared.`}>
          <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
            {found.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </Card>
      )}

      <Heading>Client categories</Heading>
      <p className="text-xs text-slate-500">
        Bars leave out groups with fewer than {MIN_CHARTED} calls or contacts behind the number; the table lists everyone.
      </p>
      <SegmentCharts rows={s.byCategory} />
      <Card title="Every number by category">
        <SegmentTable title="Category" rows={s.byCategory} />
      </Card>

      <Heading>From call to client</Heading>
      <div className="grid gap-4 md:grid-cols-2">
        <Card
          title="Funnel"
          hint={range === 'all' ? 'Includes contacts worked before the phone log began' : 'Contacts called in this period, by where they stand today'}
        >
          <BarList
            max={t.contacted}
            data={funnel.map((f, i) => ({
              label: f.label,
              value: f.value,
              display: formatNumber(f.value),
              note: i ? `${formatPercent(funnel[i - 1].value ? (f.value / funnel[i - 1].value) * 100 : 0)} of previous` : undefined,
            }))}
          />
        </Card>
        <Card title="Attempts needed to reach someone" hint="Which call first turned into a conversation">
          <BarList
            data={s.attempts.map((a) => ({
              label: a.label,
              value: a.count,
              display: formatNumber(a.count),
              note: formatPercent(
                (a.count / Math.max(1, s.attempts.reduce((n, x) => n + x.count, 0))) * 100
              ),
            }))}
          />
          <p className="text-xs text-slate-400 mt-3">{t.avgCallsPerContact.toFixed(2)} calls per contact on average</p>
        </Card>
        <Card title="Does talking longer convert?" hint="Share that became clients, by total time we talked with them">
          <ColumnChart
            format={formatPercent}
            data={s.byTalkTotal.map((b) => ({
              label: b.label,
              values: [b.conversion],
              tooltip: [b.label, `${formatPercent(b.conversion)} became clients`, `${b.clients} of ${formatNumber(b.contacts)} contacts`],
            }))}
          />
          <TableView
            head={['Total talk time', 'Contacts', 'Interested', 'Clients']}
            rows={s.byTalkTotal.map((b) => [b.label, b.contacts, formatPercent(b.interestRate), formatPercent(b.conversion)])}
          />
          <p className="text-xs text-slate-400 mt-2">
            A pattern, not proof: clients also get more calls after signing.
          </p>
        </Card>
        <Card title="Talk time by outcome" hint="Average conversation length for contacts in each status">
          <BarList
            data={s.byOutcome
              .filter((o) => o.talkCalls > 0)
              .map((o) => ({
                label: o.label,
                value: o.avgTalk,
                display: formatDuration(o.avgTalk),
                note: `${o.avgCalls.toFixed(1)} calls each`,
              }))}
          />
          <TableView
            head={['Status', 'Contacts', 'Avg talk', 'Calls each']}
            rows={s.byOutcome.map((o) => [o.label, o.contacts, o.talkCalls ? formatDuration(o.avgTalk) : '—', o.avgCalls.toFixed(1)])}
          />
        </Card>
        <Card title="How much they need the service" hint="The “Often responses” answer on each contact">
          <BarList
            data={s.interest.map((i) => ({
              label: `${i.level} – ${INTEREST_LEVELS[i.level].label}`,
              value: i.count,
              display: formatNumber(i.count),
            }))}
          />
        </Card>
        <Card title="Contact ratings" hint="The 1–5 rating given to each contact">
          <ColumnChart
            data={s.rating.map((r) => ({
              label: `${r.value} / 5`,
              values: [r.count],
              tooltip: [`Rated ${r.value} / 5`, `${formatNumber(r.count)} contacts`],
            }))}
          />
        </Card>
      </div>

      <Heading>Calls over time</Heading>
      <Card title={`Calls per ${s.trendUnit}`} hint="Answered and not answered, outbound">
        {s.trend.length ? (
          <>
            <Legend items={[{ label: 'Answered', color: BLUE }, { label: 'Not answered', color: ORANGE }]} />
            <ColumnChart
              colors={[BLUE, ORANGE]}
              data={s.trend.map((b) => ({
                label: b.label,
                values: [b.answered, b.calls - b.answered],
                tooltip: [`${unit}${b.label}`, `${formatNumber(b.calls)} calls`, `${formatNumber(b.answered)} answered`, `${formatNumber(b.calls - b.answered)} not answered`],
              }))}
            />
            <TableView
              head={[s.trendUnit === 'week' ? 'Week of' : 'Day', 'Calls', 'Answered', 'Answer rate', 'Avg talk']}
              rows={s.trend.map((b) => [b.label, b.calls, b.answered, formatPercent(b.answerRate), formatDuration(b.avgTalk)])}
            />
          </>
        ) : (
          <Empty />
        )}
      </Card>
      {s.trend.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Answer rate trend">
            <LineChart
              max={100}
              format={formatPercent}
              data={s.trend.map((b) => ({
                label: b.label,
                value: b.calls ? b.answerRate : null,
                tooltip: [`${unit}${b.label}`, b.calls ? `${formatPercent(b.answerRate)} answered` : 'No calls'],
              }))}
            />
          </Card>
          <Card title="Average talk time trend">
            <LineChart
              format={formatDuration}
              data={s.trend.map((b) => ({
                label: b.label,
                value: b.avgTalk || null,
                tooltip: [`${unit}${b.label}`, b.avgTalk ? formatDuration(b.avgTalk) : 'No conversations'],
              }))}
            />
          </Card>
        </div>
      )}

      <Heading>Best time to call</Heading>
      <Card title="Answer rate by weekday and hour" hint={`Darker means more calls get answered. Hover for numbers; cells with under ${maxHeatCalls} calls stay grey.`}>
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0.5 text-[10px] tabular-nums">
            <thead>
              <tr>
                <th />
                {s.hourLabels.map((h) => (
                  <th key={h} className="font-normal text-slate-400">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.heatmap.map((row) => (
                <tr key={row.day}>
                  <th className="pr-2 text-left font-normal text-slate-500">{row.day}</th>
                  {row.cells.map((c) => {
                    const rate = c.calls ? (c.answered / c.calls) * 100 : 0;
                    const solid = c.calls >= maxHeatCalls;
                    // One blue, light to dark, across the 30–90% band where rates actually sit.
                    const strength = Math.min(1, Math.max(0, (rate - 30) / 60));
                    return (
                      <td
                        key={c.hour}
                        title={`${row.day} ${c.hour}:00 — ${c.calls} calls${c.calls ? `, ${formatPercent(rate)} answered` : ''}`}
                        className={`h-8 min-w-[2rem] rounded text-center ${solid && strength > 0.5 ? 'text-white' : 'text-slate-600'}`}
                        style={{ background: solid ? `color-mix(in srgb, #0e3d7e ${Math.round(strength * 100)}%, #cce3fd)` : '#f1f5f9' }}
                      >
                        {solid ? Math.round(rate) : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { title: 'Calls by hour', rows: s.byHour, suffix: ':00' },
          { title: 'Calls by weekday', rows: s.byWeekday, suffix: '' },
        ].map((g) => (
          <Card key={g.title} title={g.title}>
            <ColumnChart
              data={g.rows.map((b) => ({
                label: b.label,
                values: [b.calls],
                tooltip: [`${b.label}${g.suffix}`, `${formatNumber(b.calls)} calls`, `${formatPercent(b.answerRate)} answered`, `avg talk ${formatDuration(b.avgTalk)}`],
              }))}
            />
            <TableView
              head={[g.suffix ? 'Hour' : 'Day', 'Calls', 'Answer rate', 'Avg talk']}
              rows={g.rows.map((b) => [b.label + g.suffix, b.calls, formatPercent(b.answerRate), formatDuration(b.avgTalk)])}
            />
          </Card>
        ))}
      </div>

      <Heading>Talk time</Heading>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="How long conversations last" hint="Answered outbound calls over 2 seconds">
          <ColumnChart
            data={s.durations.map((d) => ({
              label: d.label,
              values: [d.count],
              tooltip: [d.label, `${formatNumber(d.count)} conversations`, formatPercent(t.connected ? (d.count / t.connected) * 100 : 0)],
            }))}
          />
          <TableView head={['Length', 'Conversations']} rows={s.durations.map((d) => [d.label, d.count])} />
        </Card>
        <Card title="Incoming calls" hint="Not matched to contacts, so shown on their own">
          <dl className="grid grid-cols-2 gap-4">
            {[
              ['Received', formatNumber(s.inbound.calls)],
              ['Answered', `${formatNumber(s.inbound.answered)} (${formatPercent(s.inbound.calls ? (s.inbound.answered / s.inbound.calls) * 100 : 0)})`],
              ['Average talk time', formatDuration(s.inbound.avgTalk)],
              ['Total talk time', formatDuration(s.inbound.totalTalk)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-slate-500">{k}</dt>
                <dd className="text-xl font-bold text-slate-900 mt-1">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-400 mt-4">
            {formatNumber(t.unmatched)} outgoing calls matched no contact; they count in call totals but not in any category.
          </p>
        </Card>
      </div>

      <Heading>Cities</Heading>
      {s.byCity.length ? (
        <>
          <SegmentCharts rows={s.byCity} />
          <Card title="Every number by city" hint="Ten largest">
            <SegmentTable title="City" rows={s.byCity} />
          </Card>
        </>
      ) : (
        <Empty />
      )}
    </>
  );
}
