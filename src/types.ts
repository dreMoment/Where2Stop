export type StopType = 'water' | 'grocery'

/** What kind of food stop a grocery stop is. The last two are backups only. */
export type FoodKind =
  | 'petrol'
  | 'small'
  | 'big'
  | 'bakery'
  | 'mall'
  | 'petrol-unconfirmed'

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
  /** Grocery stops only. */
  food?: FoodKind
  /** Water that OpenStreetMap doesn't say is drinkable. */
  unconfirmed?: true
}

export type Variant = {
  id: string
  name: string
  filename: string
  createdAt: number
  points: TrackPoint[]
  distanceKm: number
  /** The short list shown everywhere. */
  stops: Stop[]
  /** Confirmed taps left out of the short list, so ride mode never misses a closer one. */
  spareWater: Stop[]
  fetchedAt: number | null
  fetchError: string | null
  source?: 'upload' | 'strava'
  stravaRouteId?: string
}

export type Stage = {
  id: string
  number: number
  name: string
  activeVariantId: string | null
  variants: Variant[]
}

export type Race = {
  stages: Stage[]
}

export type Screen =
  | { name: 'home' }
  | { name: 'garmin' }
  | { name: 'stage'; stageId: string }
  | { name: 'variant'; stageId: string; variantId: string }
  | { name: 'ride'; stageId: string }
