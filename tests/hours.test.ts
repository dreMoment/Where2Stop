import { describe, expect, it } from 'vitest'
import { formatWait, openingState, weekHours, type Opening } from '../src/hours'

describe('opening hours', () => {
  it('handles always-open locations', () => {
    expect(openingState('24/7').status).toBe('open')
  })

  it('counts down to closing time', () => {
    const mondayMorning = new Date(2026, 8, 7, 9, 30)
    const mondayEvening = new Date(2026, 8, 7, 19, 0)

    expect(openingState('Mo-Fr 08:00-18:00', mondayMorning).label).toBe('Open · closes in 8 h 30 min')
    expect(openingState('Mo-Fr 08:00-18:00', mondayEvening).status).toBe('closed')
  })

  it('keeps an overnight rule open after midnight', () => {
    const tuesdayAfterMidnight = new Date(2026, 8, 8, 1, 0)
    expect(openingState('Mo 22:00-02:00', tuesdayAfterMidnight)).toMatchObject({
      status: 'open',
      label: 'Open · closes in 1 h',
    })
  })

  it('treats a day missing from fully parsed rules as closed', () => {
    const saturdayMorning = new Date(2026, 10, 7, 10, 30)
    expect(openingState('Mo-Fr 07:00-12:00,14:00-18:30', saturdayMorning)).toMatchObject({
      status: 'closed',
      label: 'Closed · opens in 1 day 21 h',
    })
  })

  it('gives the time until opening only when the shop opens again later today', () => {
    const saturdayMorning = new Date(2026, 10, 7, 10, 30)
    expect(openingState('Sa 12:00-18:00', saturdayMorning)).toMatchObject({
      status: 'closed',
      label: 'Closed · opens in 1 h 30 min',
      opensIn: '1 h 30 min',
    })
    expect(openingState('Mo-Fr 08:00-18:00', saturdayMorning).opensIn).toBeUndefined()
    expect(openingState('Sa 07:00-10:00', saturdayMorning).opensIn).toBeUndefined()
  })

  it('marks a shop closed for the rest of today only when every rule is understood', () => {
    const saturdayMorning = new Date(2026, 10, 7, 10, 30)
    expect(openingState('Sa 07:00-10:00', saturdayMorning).closedRestOfToday).toBe(true)
    expect(openingState('Mo-Fr 08:00-18:00', saturdayMorning).closedRestOfToday).toBe(true)
    expect(openingState('Sa 12:00-18:00', saturdayMorning).closedRestOfToday).toBeUndefined()
    // The month rule is skipped, so the shop may still open later today.
    expect(
      openingState('Sa 07:00-10:00; Nov Sa 12:00-18:00', saturdayMorning).closedRestOfToday,
    ).toBe(false)
  })

  it('does not claim closed for the rest of today when part of a rule is ignored', () => {
    const saturdayLateMorning = new Date(2026, 10, 7, 11, 0)
    // "sunset" can't be read, so the afternoon range is unknown.
    expect(
      openingState('Sa 07:00-10:00,12:00-sunset', saturdayLateMorning).closedRestOfToday,
    ).toBe(false)
    // Holiday rules aren't evaluated, so they can't prove the shop is closed.
    expect(
      openingState('Sa 08:00-18:00; PH 08:00-10:00', saturdayLateMorning).closedRestOfToday,
    ).not.toBe(true)
    expect(
      openingState('Sa 08:00-18:00; SH 08:00-10:00', saturdayLateMorning).closedRestOfToday,
    ).not.toBe(true)
    // A quoted note may change the hours.
    expect(
      openingState('Sa 07:00-10:00; "by appointment"', saturdayLateMorning).closedRestOfToday,
    ).not.toBe(true)
    // "22:00+" has no known closing time.
    const saturdayAfterMidnight = new Date(2026, 10, 7, 0, 30)
    expect(openingState('Fr 22:00+', saturdayAfterMidnight).closedRestOfToday).not.toBe(true)
  })

  it('promises no opening when the hours are uncertain', () => {
    const saturdayLateMorning = new Date(2026, 10, 7, 11, 0)
    const state = openingState('Sa 12:00-18:00; PH 14:00-18:00', saturdayLateMorning)
    expect(state.opensIn).toBeUndefined()
    expect(state.closedRestOfToday).not.toBe(true)
  })

  it('does not count an opening at midnight as later today', () => {
    const saturdayNight = new Date(2026, 10, 7, 23, 0)
    const state = openingState('Sa 24:00-26:00', saturdayNight)
    expect(state.status).toBe('closed')
    expect(state.opensIn).toBeUndefined()
  })

  it('does not treat midnight as closing when the shop stays open', () => {
    const saturdayNight = new Date(2026, 10, 7, 23, 0)
    expect(openingState('Mo-Su 00:00-24:00', saturdayNight).label).toBe('Open 24/7')
    expect(openingState('Sa 08:00-24:00; Su 00:00-02:00', saturdayNight).closesIn).toBe('3 h')
  })

  it('gives no closing time for open-ended hours', () => {
    const saturdayNight = new Date(2026, 10, 7, 23, 0)
    const state = openingState('Sa 18:00+', saturdayNight)
    expect(state).toMatchObject({ status: 'open', label: 'Open · closing time unknown' })
    expect(state.closesIn).toBeUndefined()
  })

  it('counts from now to the next of several openings', () => {
    const lunch = new Date(2026, 5, 17, 12, 30)
    expect(openingState('Mo-Fr 07:30-12:00, 15:00-18:30', lunch).opensIn).toBe('2 h 30 min')
    expect(openingState('Mo-Sa 07:00-12:00', lunch).label).toBe('Closed · opens in 19 h')
  })

  it('writes waits with less detail the longer they are', () => {
    expect([1, 59, 60, 95, 599, 600, 1110, 1439, 1440, 2670].map(formatWait)).toEqual([
      '1 min', '59 min', '1 h', '1 h 35 min', '9 h 59 min', '10 h', '19 h', '1 day', '1 day', '1 day 21 h',
    ])
  })

  it('returns unknown for unsupported complex rules', () => {
    expect(openingState('sunrise-sunset').status).toBe('unknown')
  })
})

describe('week of opening hours for the Edge', () => {
  // The same check as `openAt` on the Edge.
  const isOpen = (week: Opening[], day: number, minute: number) =>
    week.some(
      ({ days, start, length }) =>
        ((days >> day) & 1 && minute >= start && minute < start + length) ||
        ((days >> ((day + 6) % 7)) & 1 && minute + 1440 < start + length),
    )

  it('agrees with the opening state at any time of the week', () => {
    for (const raw of [
      '24/7',
      'Mo-Sa 08:00-20:00',
      'Mo-Fr 08:00-12:00,13:30-18:30; Sa 08:00-16:00',
      'Mo-Sa 08:00-20:00; PH off',
      'Mo-Fr 07:00-19:00; We off; Su 09:00-12:00',
      'Fr,Sa 20:00-03:00',
      'Mo-Fr 08:00-18:00; Dec 24 08:00-16:00',
      'Mo-Th 18:00+',
    ]) {
      const week = weekHours(raw)!
      for (let minute = 7; minute < 7 * 1440; minute += 15) {
        // 1 November 2026 is a Sunday.
        const at = new Date(2026, 10, 1, 0, minute)
        const closed = openingState(raw, at).status === 'closed'
        expect(isOpen(week, Math.floor(minute / 1440), minute % 1440), `${raw} at ${at}`).toBe(!closed)
      }
    }
  })

  it('is null when nothing is known', () => {
    expect(weekHours(null)).toBeNull()
    expect(weekHours('by appointment')).toBeNull()
    expect(weekHours('PH off')).toBeNull()
  })

  it('knows a shop is closed on Sunday when it only adds a holiday rule', () => {
    const sunday = new Date(2026, 10, 1, 12)
    expect(openingState('Mo-Sa 08:00-20:00; PH off', sunday).status).toBe('closed')
  })
})
