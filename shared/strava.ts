export type StravaAthlete = {
  id: number
  firstname: string
  lastname: string
}

export type StravaRouteSummary = {
  id: string
  name: string
  description: string
  distanceKm: number
  elevationGainM: number
  estimatedSeconds: number | null
  isPrivate: boolean
  updatedAt: string
  source: 'strava'
}
