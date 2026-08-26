import type { TrackPoint } from './types'

function text(el: Element | null): string {
  return (el?.textContent ?? '').trim()
}

function num(el: Element, attr: string): number | null {
  const v = el.getAttribute(attr)
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function parseGpx(xml: string): { name: string; points: TrackPoint[] } {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const parseError = doc.querySelector('parsererror')
  if (parseError) throw new Error('This file is not valid GPX XML.')

  const name =
    text(doc.querySelector('trk > name')) ||
    text(doc.querySelector('rte > name')) ||
    text(doc.querySelector('name')) ||
    'Unnamed track'

  const points: TrackPoint[] = []
  const nodes = doc.querySelectorAll('trkpt, rtept')
  nodes.forEach((el) => {
    const lat = num(el, 'lat')
    const lon = num(el, 'lon')
    if (lat == null || lon == null) return
    const eleText = text(el.querySelector('ele'))
    const ele = eleText ? Number(eleText) : NaN
    points.push(Number.isFinite(ele) ? { lat, lon, ele } : { lat, lon })
  })

  if (points.length < 2) {
    throw new Error('GPX needs at least 2 track or route points.')
  }

  return { name, points }
}

export async function readGpxFile(file: File): Promise<{
  name: string
  filename: string
  points: TrackPoint[]
}> {
  const xml = await file.text()
  const parsed = parseGpx(xml)
  return {
    name: parsed.name,
    filename: file.name,
    points: parsed.points,
  }
}
