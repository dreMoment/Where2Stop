import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import handler from '../api/garmin'
import type { ApiRequest, ApiResponse } from '../lib/http'
import { parsePairCode, type GarminRoute, type GarminStop } from '../shared/garmin'

const CODE = 'ABCDE12345'
let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'garmin-test-'))
  process.env.GARMIN_STORE_DIR = dir
  await call('GET') // the Edge shows its code
})
afterEach(async () => {
  delete process.env.GARMIN_STORE_DIR
  await rm(dir, { recursive: true, force: true })
})

async function call(method: string, options: { code?: string; query?: ApiRequest['query']; body?: unknown } = {}) {
  let status = 200
  let body: unknown
  const res = {
    status(code: number) {
      status = code
      return res
    },
    setHeader: () => res,
    json(value: unknown) {
      body = value
    },
  } as unknown as ApiResponse
  await handler(
    { method, headers: { 'x-pair-code': options.code ?? CODE }, query: options.query ?? {}, body: options.body },
    res,
  )
  return { status, body: body as Record<string, unknown> }
}

function route(id: string, points = 3, stops = 1): GarminRoute {
  return {
    id,
    n: `Tour ${id} Zürich`,
    t: Array.from({ length: points }, (_, i) => [4_700_000 + i, 800_000 - i, i * 10]).flat(),
    s: Array.from({ length: stops }, (_, i): GarminStop =>
      i % 2 ? [i * 5, 20, 0, 1, `Tap ${i}`] : [i * 5, 20, 1, 1, `Shop ${i}`, Array(6).fill(1_000_000_000)],
    ),
  }
}

/** Downloads everything the way the Edge does. */
async function download() {
  const { body } = await call('GET')
  const out: GarminRoute[] = []
  for (const [id, v, n, pages] of body.r as [string, string, string, number][]) {
    const got: GarminRoute = { id, n, t: [], s: [] }
    for (let p = 0; p < pages; p++) {
      const page = (await call('GET', { query: { r: id, v, p: String(p) } })).body as Partial<GarminRoute>
      expect(JSON.stringify(page).length).toBeLessThan(8_000)
      got.t.push(...(page.t ?? []))
      got.s.push(...(page.s ?? []))
    }
    out.push(got)
  }
  return out
}

describe('Garmin route hand-over', () => {
  it('gives the Edge exactly what the app sent, in order and in small pages', async () => {
    const routes = [route('z', 700, 240), route('a')]
    expect(await call('PUT', { body: { routes } })).toMatchObject({ status: 200 })
    expect(await download()).toEqual(routes)
  })

  it('lists the length and bounding box used to find the right route', async () => {
    await call('PUT', { body: { routes: [route('a')] } })
    const [row] = (await call('GET')).body.r as unknown[][]
    expect(row!.slice(3)).toEqual([2, 20, 4_700_000, 799_998, 4_700_002, 800_000])
  })

  it('stores nothing for a code no Edge has shown', async () => {
    const code = 'ZZZZZ99999'
    const before = await readdir(dir, { recursive: true })
    expect((await call('PUT', { code, body: { routes: [route('a')] } })).status).toBe(409)
    expect((await call('GET', { code, query: { status: '1' } })).body).toEqual({ loadedAt: null })
    expect(await readdir(dir, { recursive: true })).toEqual(before)
  })

  it('knows when the Edge has loaded the routes that were sent last', async () => {
    const loadedAt = async () => (await call('GET', { query: { status: '1' } })).body.loadedAt
    const send = async (id: string) => (await call('PUT', { body: { routes: [route(id)] } })).body
    expect(await send('a')).toEqual({ loadedAt: null })
    const k = (await call('GET')).body.k as string
    expect(await loadedAt()).toBeNull()
    await call('GET', { query: { k } })
    const at = await loadedAt()
    expect(at).toBeGreaterThan(Date.now() - 5_000)
    // Asking again, or sending the same routes again, changes nothing.
    await call('GET', { query: { k } })
    expect(await send('a')).toEqual({ loadedAt: at })
    // New routes are not loaded yet, also while the Edge still reports the old ones.
    expect(await send('b')).toEqual({ loadedAt: null })
    await call('GET', { query: { k } })
    expect(await loadedAt()).toBeNull()
  })

  it('replaces older routes and only changes the version when the content changed', async () => {
    await call('PUT', { body: { routes: [route('a'), route('b')] } })
    const before = (await call('GET')).body.r as string[][]
    await call('PUT', { body: { routes: [route('b'), route('a', 4)] } })
    const after = (await call('GET')).body.r as string[][]
    expect(after.map((r) => r[0])).toEqual(['b', 'a'])
    expect(after[0]![1]).toBe(before[1]![1])
    expect(after[1]![1]).not.toBe(before[0]![1])
  })

  it('keeps codes apart, never stores them, and removes everything on request', async () => {
    await call('PUT', { body: { routes: [route('a')] } })
    expect((await call('GET', { code: 'ZZZZZ99999' })).body.r).toEqual([])
    expect((await readdir(dir, { recursive: true })).join()).not.toContain(CODE)
    await call('DELETE')
    expect((await call('GET')).body.r).toEqual([])
  })

  it('rejects bad codes and uploads', async () => {
    expect((await call('GET', { code: 'short' })).status).toBe(400)
    for (const body of [
      undefined,
      { routes: [] },
      { routes: [route('a'), route('a')] },
      { routes: [{ ...route('a'), id: '../x' }] },
      { routes: [route('a', 701)] },
      { routes: [{ ...route('a'), s: [[1, 2, 5, 0, 'x']] }] },
    ]) {
      expect((await call('PUT', { body })).status).toBe(400)
    }
  })

  it('serves nothing but route pages', async () => {
    await call('PUT', { body: { routes: [route('a')] } })
    const [[id, v]] = (await call('GET')).body.r as [[string, string]]
    expect((await call('GET', { query: { r: id, v, p: '0' } })).status).toBe(200)
    for (const query of [
      { r: id, v, p: '9' },
      { r: id, v: '00000000', p: '0' },
      { r: '../index', v, p: '0' },
      { r: id, v: '../../x', p: '0' },
    ]) {
      expect((await call('GET', { query })).status).toBe(404)
    }
  })

  it('accepts codes the way people type them', () => {
    expect(parsePairCode(' abcde-12345 ')).toBe(CODE)
    expect(parsePairCode('ABCDE-I234O')).toBe('ABCDE12340')
    expect(parsePairCode('ABCDE-1234U')).toBeNull()
  })
})
