export type StopType = 'water' | 'grocery'

export type TrackPoint = {
  lat: number
  lon: number
  ele?: number
}

export type Stop = {
  osmId: string
  type: StopType
  name: string
  lat: number
  lon: number
  alongKm: number
  distFromRouteM: number
  openingHours?: string | null
}

export type Variant = {
  id: string
  name: string
  filename: string
  createdAt: number
  points: TrackPoint[]
  distanceKm: number
  stops: Stop[]
  fetchedAt: number | null
  fetchError: string | null
  source?: 'upload' | 'strava'
  stravaRouteId?: string
}

export type MandatorySegment = {
  id: string
  name: string
  filename: string
  createdAt: number
  points: TrackPoint[]
  source?: 'upload' | 'strava'
  stravaRouteId?: string
}

export type Stage = {
  id: string
  number: number
  name: string
  activeVariantId: string | null
  variants: Variant[]
  segments: MandatorySegment[]
}

export type Race = {
  stages: Stage[]
}

export type Screen =
  | { name: 'home' }
  | { name: 'stage'; stageId: string }
  | { name: 'variant'; stageId: string; variantId: string }
  | { name: 'ride'; stageId: string }
