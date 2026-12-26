import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http'

export type ApiRequest = {
  method?: string
  headers: IncomingHttpHeaders
  query: Partial<Record<string, string | string[]>>
  url?: string
  /** Parsed when the request is JSON. */
  body?: unknown
}

export type ApiResponse = {
  status(code: number): ApiResponse
  setHeader(name: string, value: number | string | readonly string[]): ApiResponse
  getHeader(name: string): number | string | string[] | undefined
  writeHead(statusCode: number, headers?: OutgoingHttpHeaders): ApiResponse
  json(body: unknown): void
  send(body: unknown): void
  end(chunk?: unknown): void
}
