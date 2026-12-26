export type OpenStatus = 'open' | 'closed' | 'unknown'

export type OpenState = {
  status: OpenStatus
  label: string
  raw: string | null
  /** Closed now but surely opens again later today: time until then, e.g. "2 h 30 min". */
  opensIn?: string
  /** Open now: time until closing, when known. */
  closesIn?: string
  /** Closed now and for the rest of today, with every rule understood. */
  closedRestOfToday?: boolean
}

const DAY_INDEX: Record<string, number> = {
  su: 0,
  mo: 1,
  tu: 2,
  we: 3,
  th: 4,
  fr: 5,
  sa: 6,
}

export function openingState(raw: string | null | undefined, now = new Date()): OpenState {
  const text = stripComments(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return { status: 'unknown', label: 'Hours unknown', raw: null }
  if (/^24\/7$/i.test(text) || /^open 24\/7$/i.test(text)) {
    return { status: 'open', label: 'Open 24/7', raw: text }
  }

  const rules = splitRules(text)
  const day = now.getDay()
  const previousDay = (day + 6) % 7
  const mins = now.getHours() * 60 + now.getMinutes()

  let ranges: [number, number][] | null = null
  let overnightRanges: [number, number][] = []
  const understood: ParsedRule[] = []
  let fullyParsedRules = 0

  for (const rule of rules) {
    const parsed = parseRule(rule)
    if (!parsed) continue
    understood.push(parsed)
    if (!parsed.partial) fullyParsedRules += 1
    if (parsed.days.has(day)) ranges = parsed.off ? [] : parsed.ranges
    if (parsed.days.has(previousDay)) {
      overnightRanges = parsed.off
        ? []
        : parsed.ranges.filter(([, end]) => end > 24 * 60)
    }
  }

  // A skipped or partly read rule (month-specific, holiday, "sunset") might add
  // hours today, so only claim "closed for the rest of today" when every rule
  // was understood in full.
  const hasComment = /"[^"]*"/.test(raw ?? '')
  const allUnderstood = fullyParsedRules === rules.length && !hasComment

  const spans = openSpans(understood, day)
  const nextStart = spans.find(([start]) => start > mins)?.[0]
  const closedLabel = nextStart != null ? `Closed · opens in ${formatWait(nextStart - mins)}` : null

  if (ranges == null && overnightRanges.length === 0) {
    // Every rule was understood and none covers today: in OSM syntax that
    // means the place is closed today.
    if (understood.length > 0 && understood.length === rules.length) {
      return {
        status: 'closed',
        label: closedLabel ?? 'Closed today',
        raw: text,
        closedRestOfToday: allUnderstood,
      }
    }
    return { status: 'unknown', label: text, raw: text }
  }
  const openNow =
    (ranges ?? []).some(([start, end]) => mins >= start && mins < end) ||
    overnightRanges.some(([, end]) => mins < end - DAY_MIN)
  if (openNow) {
    // "18:00+" has no closing time; the midnight used for it is only a guess.
    if (/\d\+/.test(text)) return { status: 'open', label: 'Open · closing time unknown', raw: text }
    const end = spans.find(([from, to]) => from <= mins && mins < to)?.[1] ?? mins
    if (end - mins >= WEEK_MIN) return { status: 'open', label: 'Open 24/7', raw: text }
    const closesIn = formatWait(end - mins)
    return { status: 'open', label: `Open · closes in ${closesIn}`, raw: text, closesIn }
  }

  const laterToday = (ranges ?? []).some(([start]) => start > mins && start < DAY_MIN)
  return {
    status: 'closed',
    label: closedLabel ?? `Closed · ${text}`,
    raw: text,
    ...(laterToday
      ? // Only promise an opening when the hours were read in full.
        allUnderstood && nextStart != null
        ? { opensIn: formatWait(nextStart - mins) }
        : {}
      : { closedRestOfToday: allUnderstood }),
  }
}

const DAY_MIN = 24 * 60
const WEEK_MIN = 7 * DAY_MIN

/** Open on `days` (bit 0 is Sunday) from `start` for `length` minutes, maybe past midnight. */
export type Opening = { days: number; start: number; length: number }

const ALL_DAYS = 0b1111111

/**
 * The opening hours of a normal week. Null when unknown. Days that no readable rule
 * covers count as open unless every rule was read, so a shop is only called closed
 * when it surely is.
 */
export function weekHours(raw: string | null | undefined): Opening[] | null {
  const text = stripComments(raw ?? '').trim()
  if (!text) return null
  if (/^(open )?24\/7$/i.test(text)) return [{ days: ALL_DAYS, start: 0, length: DAY_MIN }]
  const rules = splitRules(text)
  const understood = rules.map(parseRule).filter((rule) => rule !== null)
  if (understood.length === 0) return null
  const week: Opening[] = []
  const add = (day: number, start: number, length: number) => {
    const same = week.find((entry) => entry.start === start && entry.length === length)
    if (same) same.days |= 1 << day
    else week.push({ days: 1 << day, start, length })
  }
  for (let day = 0; day < 7; day++) {
    // The last rule for a day wins.
    const rule = understood.filter((entry) => entry.days.has(day)).at(-1)
    if (!rule) {
      if (understood.length < rules.length) add(day, 0, DAY_MIN)
    } else if (!rule.off) {
      for (const [start, end] of rule.ranges) add(day, start, end - start)
    }
  }
  return week
}

/**
 * Opening spans from yesterday to a good week ahead, in minutes from today's
 * midnight. Spans that touch are joined, so being open past midnight or
 * around the clock doesn't look like closing at 00:00.
 */
function openSpans(rules: ParsedRule[], today: number): [number, number][] {
  const all: [number, number][] = []
  for (let offset = -1; offset <= 8; offset++) {
    const day = (today + offset + 7) % 7
    // The last rule for a day wins.
    const rule = rules.filter((entry) => entry.days.has(day)).at(-1)
    if (!rule || rule.off) continue
    for (const [start, end] of rule.ranges) {
      all.push([start + offset * DAY_MIN, end + offset * DAY_MIN])
    }
  }
  all.sort((a, b) => a[0] - b[0])
  const joined: [number, number][] = []
  for (const [start, end] of all) {
    const last = joined.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else joined.push([start, end])
  }
  return joined
}

/** "45 min", "2 h 30 min", "14 h", "1 day 20 h": less detail the longer the wait. */
export function formatWait(mins: number): string {
  if (mins < 60) return `${mins} min`
  if (mins < 10 * 60) {
    const rest = mins % 60
    return `${Math.floor(mins / 60)} h${rest ? ` ${rest} min` : ''}`
  }
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.floor(hours / 24)
  const rest = hours % 24
  return `${days} day${days === 1 ? '' : 's'}${rest ? ` ${rest} h` : ''}`
}

/** Without "PH off": holidays aren't evaluated, and it says nothing about other days. */
function splitRules(text: string): string[] {
  return text
    .split(';')
    .map((rule) => rule.trim())
    .filter((rule) => rule && !/^(PH|SH)(\s*,\s*(PH|SH))*\s+(off|closed)$/i.test(rule))
}

function stripComments(s: string): string {
  return s.replace(/"[^"]*"/g, ' ').replace(/\s+/g, ' ')
}

type ParsedRule = {
  days: Set<number>
  off: boolean
  ranges: [number, number][]
  /** Part of the rule was ignored (holiday selector, unreadable time range). */
  partial: boolean
}

function parseRule(rule: string): ParsedRule | null {
  let text = rule.trim()
  if (!text || /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|week|year|\d{4})/i.test(text)) {
    return null
  }
  // Holidays aren't evaluated, so a PH/SH rule is applied as if it were plain.
  let partial = /\b(PH|SH)\b/i.test(text)
  text = text
    .replace(/\b(PH|SH)\b/gi, '')
    .replace(/,\s*,/g, ',')
    .replace(/(Mo|Tu|We|Th|Fr|Sa|Su)\s*,\s*(?=\d)/gi, '$1 ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text || /^off$/i.test(text)) return null

  const dayMatch = text.match(
    /^((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?(?:\s*,\s*(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?)*)\s+(.*)$/i,
  )
  let days: Set<number>
  let rest: string
  if (dayMatch) {
    days = parseDays(dayMatch[1]!)
    rest = dayMatch[2]!.trim()
  } else {
    days = new Set([0, 1, 2, 3, 4, 5, 6])
    rest = text
  }

  if (/^(off|closed)$/i.test(rest)) return { days, off: true, ranges: [], partial }

  const ranges: [number, number][] = []
  const chunks = rest.split(',').map((c) => c.trim()).filter(Boolean)
  for (const chunk of chunks) {
    const plus = chunk.match(/^(\d{1,2}):(\d{2})\+$/)
    if (plus) {
      // Open-ended: the closing time is unknown, midnight is only a guess.
      partial = true
      ranges.push([Number(plus[1]) * 60 + Number(plus[2]), 24 * 60])
      continue
    }
    const span = chunk.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/)
    if (!span || span[0].length !== chunk.length) partial = true
    if (!span) continue
    let start = Number(span[1]) * 60 + Number(span[2])
    let end = Number(span[3]) * 60 + Number(span[4])
    if (end <= start) end += 24 * 60
    ranges.push([start, end])
  }
  if (ranges.length === 0) return null
  return { days, off: false, ranges, partial }
}

function parseDays(spec: string): Set<number> {
  const out = new Set<number>()
  for (const part of spec.split(',').map((p) => p.trim()).filter(Boolean)) {
    const [a, b] = part.split('-').map((x) => x.trim().toLowerCase())
    const start = DAY_INDEX[a ?? '']
    if (start == null) continue
    if (b == null) {
      out.add(start)
      continue
    }
    const end = DAY_INDEX[b]
    if (end == null) continue
    let i = start
    for (;;) {
      out.add(i)
      if (i === end) break
      i = (i + 1) % 7
    }
  }
  return out
}
