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

  it('returns unknown for unsupported complex rules', () => {
    expect(openingState('sunrise-sunset').status).toBe('unknown')
  })
})
