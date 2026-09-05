// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { parseGpx } from '../src/gpx'

describe('GPX parsing', () => {
  it('reads a named track and optional elevation', () => {
    const result = parseGpx(`<?xml version="1.0"?>
      <gpx xmlns="http://www.topografix.com/GPX/1/1">
        <trk><name>Alpine stage</name><trkseg>
          <trkpt lat="46.1" lon="7.2"><ele>1234</ele></trkpt>
          <trkpt lat="46.2" lon="7.3" />
        </trkseg></trk>
      </gpx>`)

    expect(result).toEqual({
      name: 'Alpine stage',
      points: [
        { lat: 46.1, lon: 7.2, ele: 1234 },
        { lat: 46.2, lon: 7.3 },
      ],
    })
  })

  it('rejects malformed XML and invalid coordinates', () => {
    expect(() => parseGpx('<gpx><trk>')).toThrow('not valid GPX XML')
    expect(() =>
      parseGpx('<gpx><trk><trkseg><trkpt lat="91" lon="7"/><trkpt lat="46" lon="7"/></trkseg></trk></gpx>'),
    ).toThrow('1 track point with invalid coordinates')
  })

  it('requires at least two usable points', () => {
    expect(() => parseGpx('<gpx><rte><rtept lat="46" lon="7"/></rte></gpx>')).toThrow(
      'at least 2',
    )
  })
})
