import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { del, get, put } from '@vercel/blob'
import { GARMIN_KEEP_DAYS } from '../shared/garmin.js'

/** Small private files, grouped in folders and deleted after GARMIN_KEEP_DAYS. */
export type FileStore = {
  /** 'cached' may be a minute behind a file that was overwritten. */
  read(folder: string, name: string, freshness: 'latest' | 'cached'): Promise<string | null>
  write(folder: string, name: string, text: string): Promise<void>
  remove(folder: string, names: string[]): Promise<void>
}

const blobStore: FileStore = {
  async read(folder, name, freshness) {
    const found = await get(`${folder}/${name}`, {
      access: 'private',
      useCache: freshness === 'cached',
    })
    return found?.stream ? new Response(found.stream).text() : null
  },
  async write(folder, name, text) {
    await put(`${folder}/${name}`, text, {
      access: 'private',
      allowOverwrite: true,
      contentType: 'application/json',
      ttlDays: GARMIN_KEEP_DAYS,
    })
  },
  async remove(folder, names) {
    if (names.length > 0) await del(names.map((name) => `${folder}/${name}`))
  },
}

/** For local development and tests. */
export function diskStore(root: string): FileStore {
  return {
    read: (folder, name) => readFile(path.join(root, folder, name), 'utf8').catch(() => null),
    async write(folder, name, text) {
      await mkdir(path.join(root, folder), { recursive: true })
      await writeFile(path.join(root, folder, name), text)
    },
    async remove(folder, names) {
      await Promise.all(names.map((name) => rm(path.join(root, folder, name), { force: true })))
    },
  }
}

export function garminStore(): FileStore | null {
  if (process.env.GARMIN_STORE_DIR) return diskStore(process.env.GARMIN_STORE_DIR)
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return blobStore
  return null
}
