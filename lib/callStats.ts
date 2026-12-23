import { supabase } from './supabase';

// Every number on the Statistics page, computed from the PBX log (call_events)
// joined to the contacts those calls matched.
//
// Two units are counted, and they're not interchangeable:
//   - calls:    rows in the log (volume, answer rate, talk time)
//   - contacts: companies (reached, interested, became a client)
// Outcomes come from a contact's CURRENT stage and interest level.

const PAGE = 1000;
const MAX_ROWS = 100000;
const TBILISI_OFFSET_MS = 4 * 3600 * 1000; // fixed UTC+4, no DST
const DAY_MS = 86400 * 1000;

// Same threshold the webhook uses: a shorter "answered" call isn't a conversation.
const CONNECTED_MIN_SECONDS = 2;
// Interest 3+ = "would switch for better terms", "will need it soon", "urgent".
const INTERESTED_MIN_LEVEL = 3;

export const RANGES = [
  { key: 'all', label: 'All time', days: null },
  { key: '90', label: 'Last 90 days', days: 90 },
  { key: '30', label: 'Last 30 days', days: 30 },
  { key: '7', label: 'Last 7 days', days: 7 },
] as const;

export type RangeKey = (typeof RANGES)[number]['key'];

export function parseRange(v: string | undefined): RangeKey {
  return RANGES.some((r) => r.key === v) ? (v as RangeKey) : 'all';
}

type Call = {
  call_time: string | null;
  created_at: string;
  direction: string | null;
  status: string | null;
  duration: number | null;
  matched_contact_ids: string[] | null;
};

type ContactRow = {
  id: string;
  stage: string;
  category: string | null;
  city: string | null;
  interest_level: number | null;
  rating: number | null;
};

async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

const CONTACT_COLUMNS = 'id, stage, category, city, interest_level, rating';

async function loadData() {
  const [calls, worked] = await Promise.all([
    fetchAll<Call>((from, to) =>
      supabase
        .from('call_events')
        .select('call_time, created_at, direction, status, duration, matched_contact_ids')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    ),
    // Anyone a human or the phone system has touched.
    fetchAll<ContactRow>((from, to) =>
      supabase
        .from('contacts')
        .select(CONTACT_COLUMNS)
        .or('stage.neq.lead,interest_level.not.is.null,rating.not.is.null')
        .order('id', { ascending: true })
        .range(from, to)
    ),
  ]);

  const contacts = new Map(worked.map((c) => [c.id, c]));
  // Matched by a call but since moved back to plain "lead".
  const missing = Array.from(new Set(calls.flatMap((c) => c.matched_contact_ids ?? []))).filter(
    (id) => !contacts.has(id)
  );
  for (let i = 0; i < missing.length; i += 150) {
    const { data, error } = await supabase
      .from('contacts')
      .select(CONTACT_COLUMNS)
      .in('id', missing.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as ContactRow[]) contacts.set(c.id, c);
  }

  return { calls, contacts };
}

/* ------------------------------------------------------------ helpers ----- */

const isInbound = (c: Call) => (c.direction ?? '').toLowerCase().startsWith('in');
const isAnswered = (c: Call) => (c.status ?? '').toUpperCase() === 'ANSWERED';
const isConnected = (c: Call) => isAnswered(c) && (c.duration ?? 0) > CONNECTED_MIN_SECONDS;
const callMs = (c: Call) => Date.parse(c.call_time ?? c.created_at);

const ratio = (a: number, b: number) => (b ? (a / b) * 100 : 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const CATEGORY_NAMES: Record<string, string> = {
  BREVO: 'Brevo list',
  'LAW COMPANIES': 'Law companies',
  CONSTRUCTION: 'Construction',
  'WHOLESALE AND RETAIL TRADE; REPAIR OF MOTOR VEHICLES AND MOTORCYCLES': 'Wholesale & retail trade',
};

function categoryName(raw: string | null): string {
  if (!raw) return 'Uncategorised';
  if (CATEGORY_NAMES[raw]) return CATEGORY_NAMES[raw];
  return raw === raw.toUpperCase() ? raw.charAt(0) + raw.slice(1).toLowerCase() : raw;
}

// Scraped addresses spell the same city several ways ("ქ.თბილისი",
// "საბურთალოს რაიონი"), which would split Tbilisi into a dozen rows.
const TBILISI_DISTRICTS =
  /^(საბურთალო|ვაკე|ვაკი|ისნი|გლდანი|სამგორი|ნაძალადევი|დიდუბე|დიდუბი|ჩუღურეთი|კრწანისი|მთაწმინდა|მთაწმინდი)ს?\s+რაიონი$/;

function cityName(raw: string | null): string {
  const s = (raw ?? '').trim().replace(/^ქ\s*[.\s]\s*/, '').trim();
  if (!s) return 'Unknown';
  return TBILISI_DISTRICTS.test(s) ? 'თბილისი' : s;
}

/* -------------------------------------------------------------- types ----- */

export type Segment = {
  name: string;
  contacts: number; // contacted
  reached: number;
  interested: number;
  clients: number;
  clientsNotCalled: number; // clients with no call in the log
  calls: number;
  answerRate: number;
  talkCalls: number; // connected calls behind the averages
  avgTalk: number;
  totalTalk: number;
  reachRate: number; // reached ÷ contacted
  interestRate: number; // interested ÷ reached
  conversion: number; // clients ÷ contacted
  reachedConversion: number; // clients ÷ reached
  avgInterest: number | null;
  avgRating: number | null;
};

export type Bucket = { label: string; calls: number; answered: number; answerRate: number; avgTalk: number };

/* ------------------------------------------------------------ compute ----- */

export async function getCallStats(range: RangeKey) {
  const { calls: allCalls, contacts } = await loadData();

  const days = RANGES.find((r) => r.key === range)!.days;
  const todayStart = Math.floor((Date.now() + TBILISI_OFFSET_MS) / DAY_MS) * DAY_MS - TBILISI_OFFSET_MS;
  const since = days ? todayStart - (days - 1) * DAY_MS : -Infinity;
  const inRange = allCalls.filter((c) => callMs(c) >= since);
  const outbound = inRange.filter((c) => !isInbound(c));
  const inbound = inRange.filter(isInbound);

  /* ---- per contact ---- */
  type Agg = { calls: number; answered: number; talk: number[]; firstConnectAttempt: number | null };
  const perContact = new Map<string, Agg>();
  const ordered = [...outbound].sort((a, b) => callMs(a) - callMs(b));
  for (const call of ordered) {
    for (const id of call.matched_contact_ids ?? []) {
      if (!contacts.has(id)) continue;
      let a = perContact.get(id);
      if (!a) perContact.set(id, (a = { calls: 0, answered: 0, talk: [], firstConnectAttempt: null }));
      a.calls++;
      if (isAnswered(call)) a.answered++;
      if (isConnected(call)) {
        a.talk.push(call.duration!);
        a.firstConnectAttempt ??= a.calls;
      }
    }
  }

  // "All time" also counts contacts worked before the phone log began; a date
  // range can only go by what the log shows in that window.
  const population: ContactRow[] = days
    ? Array.from(perContact.keys(), (id) => contacts.get(id)!)
    : Array.from(contacts.values()).filter((c) => c.stage !== 'lead' || perContact.has(c.id));

  // Each step is a subset of the one before, so the funnel can only narrow.
  const isReached = (c: ContactRow) =>
    ['called_answered', 'follow_up', 'done'].includes(c.stage) ||
    c.interest_level !== null ||
    (perContact.get(c.id)?.talk.length ?? 0) > 0;
  const isClient = (c: ContactRow) => c.stage === 'done';
  const isInterested = (c: ContactRow) =>
    isReached(c) &&
    ((c.interest_level ?? -1) >= INTERESTED_MIN_LEVEL || c.stage === 'follow_up' || isClient(c));

  /* ---- segments (category, city) ---- */
  function segment(key: (c: ContactRow) => string): Segment[] {
    type S = {
      people: ContactRow[];
      calls: number;
      answered: number;
      talk: number[];
    };
    const groups = new Map<string, S>();
    const get = (k: string) => {
      let g = groups.get(k);
      if (!g) groups.set(k, (g = { people: [], calls: 0, answered: 0, talk: [] }));
      return g;
    };
    for (const c of population) get(key(c)).people.push(c);
    for (const call of outbound) {
      // A shared number can match several companies; count the call once per group.
      const keys = new Set(
        (call.matched_contact_ids ?? []).flatMap((id) => {
          const c = contacts.get(id);
          return c ? [key(c)] : [];
        })
      );
      for (const k of Array.from(keys)) {
        const g = get(k);
        g.calls++;
        if (isAnswered(call)) g.answered++;
        if (isConnected(call)) g.talk.push(call.duration!);
      }
    }
    return Array.from(groups, ([name, g]) => {
      const reached = g.people.filter(isReached).length;
      const interested = g.people.filter(isInterested).length;
      const clients = g.people.filter(isClient).length;
      const interest = g.people.flatMap((c) => (c.interest_level === null ? [] : [c.interest_level]));
      const rating = g.people.flatMap((c) => (c.rating === null ? [] : [c.rating]));
      return {
        name,
        contacts: g.people.length,
        reached,
        interested,
        clients,
        clientsNotCalled: g.people.filter((c) => isClient(c) && !perContact.has(c.id)).length,
        calls: g.calls,
        answerRate: ratio(g.answered, g.calls),
        talkCalls: g.talk.length,
        avgTalk: mean(g.talk),
        totalTalk: g.talk.reduce((s, x) => s + x, 0),
        reachRate: ratio(reached, g.people.length),
        interestRate: ratio(interested, reached),
        conversion: ratio(clients, g.people.length),
        reachedConversion: ratio(clients, reached),
        avgInterest: interest.length ? mean(interest) : null,
        avgRating: rating.length ? mean(rating) : null,
      };
    }).sort((a, b) => b.contacts - a.contacts);
  }

  const byCategory = segment((c) => categoryName(c.category));
  const allCities = segment((c) => cityName(c.city));
  const byCity = allCities.filter((s) => s.name !== 'Unknown').slice(0, 10);

  /* ---- time buckets ---- */
  function bucket(labels: string[], index: (local: Date) => number): Bucket[] {
    const acc = labels.map(() => ({ calls: 0, answered: 0, talk: [] as number[] }));
    for (const c of outbound) {
      const b = acc[index(new Date(callMs(c) + TBILISI_OFFSET_MS))];
      if (!b) continue;
      b.calls++;
      if (isAnswered(c)) b.answered++;
      if (isConnected(c)) b.talk.push(c.duration!);
    }
    return acc.map((b, i) => ({
      label: labels[i],
      calls: b.calls,
      answered: b.answered,
      answerRate: ratio(b.answered, b.calls),
      avgTalk: mean(b.talk),
    }));
  }

  const hoursSeen = outbound.map((c) => new Date(callMs(c) + TBILISI_OFFSET_MS).getUTCHours());
  const firstHour = hoursSeen.reduce((a, b) => Math.min(a, b), 23);
  const lastHour = hoursSeen.reduce((a, b) => Math.max(a, b), firstHour);
  const hourLabels = Array.from({ length: lastHour - firstHour + 1 }, (_, i) =>
    String(firstHour + i).padStart(2, '0')
  );
  const byHour = bucket(hourLabels, (d) => d.getUTCHours() - firstHour);

  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const weekday = (d: Date) => (d.getUTCDay() + 6) % 7;
  const byWeekday = bucket(WEEKDAYS, weekday);

  const heatmap = WEEKDAYS.map((day, wd) => ({
    day,
    cells: hourLabels.map((hour, h) => ({ hour, calls: 0, answered: 0, wd, h })),
  }));
  for (const c of outbound) {
    const d = new Date(callMs(c) + TBILISI_OFFSET_MS);
    const cell = heatmap[weekday(d)].cells[d.getUTCHours() - firstHour];
    cell.calls++;
    if (isAnswered(c)) cell.answered++;
  }

  // Trend: one point per day for short ranges, per week (from Monday) beyond.
  let trend: Bucket[] = [];
  let trendUnit: 'day' | 'week' = 'day';
  if (outbound.length) {
    const dayIndex = (ms: number) => Math.floor((ms + TBILISI_OFFSET_MS) / DAY_MS);
    const lastDay = dayIndex(Date.now());
    let firstDay = days ? dayIndex(since) : dayIndex(callMs(ordered[0]));
    trendUnit = lastDay - firstDay > 45 ? 'week' : 'day';
    const step = trendUnit === 'week' ? 7 : 1;
    // Day 0 (1 Jan 1970) was a Thursday.
    if (trendUnit === 'week') firstDay -= (firstDay + 3) % 7;
    const labels: string[] = [];
    for (let d = firstDay; d <= lastDay; d += step) {
      labels.push(
        new Date(d * DAY_MS).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
      );
    }
    trend = bucket(labels, (d) => Math.floor((Math.floor(d.getTime() / DAY_MS) - firstDay) / step));
  }

  /* ---- talk time ---- */
  const connected = outbound.filter(isConnected);
  const talk = connected.map((c) => c.duration!);

  const DURATION_BUCKETS = [
    { label: '3–15s', max: 15 },
    { label: '16–30s', max: 30 },
    { label: '31–60s', max: 60 },
    { label: '1–2m', max: 120 },
    { label: '2–3m', max: 180 },
    { label: '3–5m', max: 300 },
    { label: '5–10m', max: 600 },
    { label: '10m+', max: Infinity },
  ];
  const durations = DURATION_BUCKETS.map((b, i) => ({
    label: b.label,
    count: talk.filter((t) => t <= b.max && (i === 0 || t > DURATION_BUCKETS[i - 1].max)).length,
  }));

  // Conversion by how long we've talked with that contact in total.
  const TALK_TOTALS = [
    { label: 'None', min: 0, max: 0 },
    { label: '<30s', min: 1, max: 29 },
    { label: '30s–1m', min: 30, max: 59 },
    { label: '1–3m', min: 60, max: 179 },
    { label: '3–5m', min: 180, max: 299 },
    { label: '5m+', min: 300, max: Infinity },
  ];
  const called = population.filter((c) => perContact.has(c.id));
  const byTalkTotal = TALK_TOTALS.map((b) => {
    const group = called.filter((c) => {
      const total = perContact.get(c.id)!.talk.reduce((s, x) => s + x, 0);
      return total >= b.min && total <= b.max;
    });
    return {
      label: b.label,
      contacts: group.length,
      interested: group.filter(isInterested).length,
      clients: group.filter(isClient).length,
      interestRate: ratio(group.filter(isInterested).length, group.length),
      conversion: ratio(group.filter(isClient).length, group.length),
    };
  });

  const OUTCOMES: [string, string][] = [
    ['done', 'Became client'],
    ['follow_up', 'Follow-up'],
    ['called_answered', 'Called + answered'],
    ['lost', 'Lost'],
    ['didnt_answer', "Didn't answer"],
    ['lead', 'Lead'],
  ];
  const byOutcome = OUTCOMES.map(([stage, label]) => {
    const group = population.filter((c) => c.stage === stage);
    const t = group.flatMap((c) => perContact.get(c.id)?.talk ?? []);
    const calledInGroup = group.filter((c) => perContact.has(c.id));
    return {
      stage,
      label,
      contacts: group.length,
      avgTalk: mean(t),
      talkCalls: t.length,
      avgCalls: mean(calledInGroup.map((c) => perContact.get(c.id)!.calls)),
    };
  }).filter((o) => o.contacts > 0);

  /* ---- attempts until first conversation ---- */
  const attempts = ['1st call', '2nd call', '3rd call', '4th or later', 'Not reached yet'].map((label) => ({
    label,
    count: 0,
  }));
  for (const a of Array.from(perContact.values())) {
    attempts[a.firstConnectAttempt === null ? 4 : Math.min(a.firstConnectAttempt, 4) - 1].count++;
  }

  /* ---- interest & rating ---- */
  const interest = [0, 1, 2, 3, 4, 5].map((level) => ({
    level,
    count: population.filter((c) => c.interest_level === level).length,
  }));
  const rating = [1, 2, 3, 4, 5].map((value) => ({
    value,
    count: population.filter((c) => c.rating === value).length,
  }));

  const reached = population.filter(isReached).length;
  const interested = population.filter(isInterested).length;
  const clients = population.filter(isClient).length;
  const activeDays = new Set(outbound.map((c) => Math.floor((callMs(c) + TBILISI_OFFSET_MS) / DAY_MS))).size;
  const inboundTalk = inbound.filter(isConnected).map((c) => c.duration!);
  const answered = outbound.filter(isAnswered).length;

  return {
    logStart: allCalls.length ? allCalls.reduce((m, c) => Math.min(m, callMs(c)), Infinity) : null,
    totals: {
      calls: outbound.length,
      answered,
      answerRate: ratio(answered, outbound.length),
      connected: connected.length,
      avgTalk: mean(talk),
      medianTalk: median(talk),
      totalTalk: talk.reduce((s, x) => s + x, 0),
      longestTalk: talk.reduce((m, x) => Math.max(m, x), 0),
      longCallShare: ratio(talk.filter((t) => t >= 60).length, talk.length),
      activeDays,
      callsPerDay: activeDays ? outbound.length / activeDays : 0,
      avgCallsPerContact: mean(Array.from(perContact.values(), (a) => a.calls)),
      contacted: population.length,
      reached,
      interested,
      clients,
      clientsNotCalled: population.filter((c) => isClient(c) && !perContact.has(c.id)).length,
      reachRate: ratio(reached, population.length),
      conversion: ratio(clients, population.length),
      reachedConversion: ratio(clients, reached),
      lost: population.filter((c) => c.stage === 'lost').length,
      followUp: population.filter((c) => c.stage === 'follow_up').length,
      unmatched: outbound.filter((c) => !c.matched_contact_ids?.length).length,
    },
    inbound: {
      calls: inbound.length,
      answered: inbound.filter(isAnswered).length,
      avgTalk: mean(inboundTalk),
      totalTalk: inboundTalk.reduce((s, x) => s + x, 0),
    },
    byCategory,
    byCity,
    byHour,
    byWeekday,
    heatmap,
    hourLabels,
    trend,
    trendUnit,
    durations,
    byTalkTotal,
    byOutcome,
    attempts,
    interest,
    rating,
  };
}

export type CallStats = Awaited<ReturnType<typeof getCallStats>>;
