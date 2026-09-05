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

  it('returns unknown for unsupported complex rules', () => {
    expect(openingState('sunrise-sunset').status).toBe('unknown')
  })
})
