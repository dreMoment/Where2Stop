import { describe, expect, it } from 'vitest'
import { openingState } from '../src/hours'

describe('opening hours', () => {
  it('handles always-open locations', () => {
    expect(openingState('24/7').status).toBe('open')
  })

  it('reports opening and closing times on the current day', () => {
    const mondayMorning = new Date(2026, 8, 7, 9, 30)
    const mondayEvening = new Date(2026, 8, 7, 19, 0)

    expect(openingState('Mo-Fr 08:00-18:00', mondayMorning).label).toBe('Open until 18:00')
    expect(openingState('Mo-Fr 08:00-18:00', mondayEvening).status).toBe('closed')
  })

  it('keeps an overnight rule open after midnight', () => {
    const tuesdayAfterMidnight = new Date(2026, 8, 8, 1, 0)
    expect(openingState('Mo 22:00-02:00', tuesdayAfterMidnight)).toMatchObject({
      status: 'open',
      label: 'Open until 02:00',
    })
  })

  it('treats a day missing from fully parsed rules as closed', () => {
    const saturdayMorning = new Date(2026, 10, 7, 10, 30)
    expect(openingState('Mo-Fr 07:00-12:00,14:00-18:30', saturdayMorning)).toMatchObject({
      status: 'closed',
      label: 'Closed today · opens Mon 07:00',
    })
  })

  it('gives the opening time only when the shop opens again later today', () => {
    const saturdayMorning = new Date(2026, 10, 7, 10, 30)
    expect(openingState('Sa 12:00-18:00', saturdayMorning)).toMatchObject({
      status: 'closed',
      opensToday: '12:00',
    })
    expect(openingState('Mo-Fr 08:00-18:00', saturdayMorning).opensToday).toBeUndefined()
    expect(openingState('Sa 07:00-10:00', saturdayMorning).opensToday).toBeUndefined()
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

  it('gives no opening time when the hours are uncertain', () => {
    const saturdayLateMorning = new Date(2026, 10, 7, 11, 0)
    const state = openingState('Sa 12:00-18:00; PH 14:00-18:00', saturdayLateMorning)
    expect(state.opensToday).toBeUndefined()
    expect(state.closedRestOfToday).not.toBe(true)
  })

  it('does not count an opening at midnight as later today', () => {
    const saturdayNight = new Date(2026, 10, 7, 23, 0)
    const state = openingState('Sa 24:00-26:00', saturdayNight)
    expect(state.status).toBe('closed')
    expect(state.opensToday).toBeUndefined()
  })

  it('returns unknown for unsupported complex rules', () => {
    expect(openingState('sunrise-sunset').status).toBe('unknown')
  })
})
