export type OpenStatus = 'open' | 'closed' | 'unknown'

export type OpenState = {
  status: OpenStatus
  label: string
  raw: string | null
  /** Closed now but opens again later today, as "HH:MM". */
  opensToday?: string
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

  const rules = text.split(';').map((r) => r.trim()).filter(Boolean)
  const day = now.getDay()
  const previousDay = (day + 6) % 7
  const mins = now.getHours() * 60 + now.getMinutes()

  let ranges: [number, number][] | null = null
  let overnightRanges: [number, number][] = []
  let parsedRules = 0
  let fullyParsedRules = 0

  for (const rule of rules) {
    const parsed = parseRule(rule)
    if (!parsed) continue
    parsedRules += 1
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

  if (ranges == null && overnightRanges.length === 0) {
    // Every rule was understood and none covers today: in OSM syntax that
    // means the place is closed today.
    if (parsedRules > 0 && parsedRules === rules.length) {
      const next = nextOpenLabel(rules, now)
      return {
        status: 'closed',
        label: next ? `Closed today · opens ${next}` : 'Closed today',
        raw: text,
        closedRestOfToday: allUnderstood,
      }
    }
    return { status: 'unknown', label: text, raw: text }
  }
  const activeRanges = [...(ranges ?? []), ...overnightRanges]
  if (activeRanges.length === 0) {
    const next = nextOpenLabel(rules, now)
    return {
      status: 'closed',
      label: next ? `Closed · opens ${next}` : `Closed · ${text}`,
      raw: text,
      closedRestOfToday: allUnderstood,
    }
  }

  for (const [start, end] of activeRanges) {
    if (inRange(mins, start, end)) {
      const until = formatMins(end >= 24 * 60 ? end - 24 * 60 : end)
      return { status: 'open', label: `Open until ${until}`, raw: text }
    }
  }

  const later = (ranges ?? [])
    .map(([start]) => start)
    .filter((start) => start > mins && start < 24 * 60)
    .sort((a, b) => a - b)[0]
  if (later != null) {
    const opensAt = formatMins(later)
    return {
      status: 'closed',
      label: `Closed · opens ${opensAt}`,
      raw: text,
      // Only promise a time when the hours were read in full.
      ...(allUnderstood ? { opensToday: opensAt } : {}),
    }
  }
  const next = nextOpenLabel(rules, now)
  return {
    status: 'closed',
    label: next ? `Closed · opens ${next}` : `Closed · ${text}`,
    raw: text,
    closedRestOfToday: allUnderstood,
  }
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

function inRange(mins: number, start: number, end: number): boolean {
  if (end <= 24 * 60) return mins >= start && mins < end
  return mins >= start || mins < end - 24 * 60
}

function formatMins(mins: number): string {
  const wrapped = ((mins % (24 * 60)) + 24 * 60) % (24 * 60)
  const h = Math.floor(wrapped / 60)
  const m = wrapped % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function nextOpenLabel(rules: string[], now: Date): string | null {
  for (let add = 1; add <= 7; add++) {
    const d = new Date(now)
    d.setDate(d.getDate() + add)
    d.setHours(0, 0, 0, 0)
    let ranges: [number, number][] | null = null
    for (const rule of rules) {
      const parsed = parseRule(rule)
      if (!parsed || !parsed.days.has(d.getDay())) continue
      ranges = parsed.off ? [] : parsed.ranges
    }
    if (ranges && ranges.length > 0) {
      const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]
      return add === 1 ? `${formatMins(ranges[0]![0])} tomorrow` : `${dayName} ${formatMins(ranges[0]![0])}`
    }
  }
  return null
}
