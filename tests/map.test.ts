// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { escapeHtml } from '../src/map'

describe('map popup escaping', () => {
  it('escapes all HTML-significant characters', () => {
    expect(escapeHtml(`<Tom & "Sam's">`)).toBe(
      '&lt;Tom &amp; &quot;Sam&#39;s&quot;&gt;',
    )
  })
})
