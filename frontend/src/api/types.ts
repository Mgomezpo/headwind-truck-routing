// Shapes returned by the Django API (backend/routing/planner.py, drive.py).

export type Risk = 0 | 1 | 2 | 3 | 4
export const RISK_LABELS = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'] as const

export interface Place {
  label: string
  lon: number
  lat: number
}

export interface Checkpoint {
  mile: number
  coord: [number, number]
  drive_h: number
  eta: string
  risk: Risk
  driver: 'wind' | 'rain' | 'snow'
  load_adjusted: boolean
  by_condition: { wind: Risk; rain: Risk; snow: Risk }
  weather: { wind_mph: number; gust_mph: number; rain_in_hr: number; snow_in_hr: number }
  risk_by_hour: string
}

export interface Stop {
  name: string
  kind: 'rest_area' | 'truck_parking' | 'truck_stop'
  mile: number
  lon: number
  lat: number
  spots?: number
  where?: string
}

export interface Rest {
  kind: 'break' | 'reset'
  duration_h: number
  mile: number
  at: string
  coord: [number, number]
}

export interface RouteResult {
  id: number
  name: string
  source: string
  distance_mi: number
  drive_h: number
  travel_h: number
  arrival: string
  geometry: [number, number][]
  summary: { miles_by_risk: [number, number, number, number, number]; avg_risk: number; worst_checkpoint: number }
  rests: Rest[]
  checkpoints: Checkpoint[]
  stops: Stop[]
}

export interface HeatmapFrame {
  risk: (number | null)[]
  wind: (number | null)[]
  precip: (number | null)[]
}

export interface Plan {
  provider: 'tomtom' | 'osrm'
  scenario: 'live' | 'demo-storm'
  request: {
    origin: Place
    destination: Place
    departure: string
    load_lb: number
    interval_mi: number
    driven_today_h: number
    include_rests: boolean
  }
  window: { start: string; hours: number }
  weather_grid_deg: number
  routes: RouteResult[]
  ranking: number[]
  recommendation: { route: number; reason: string; go: boolean }
  departure_advice: null | {
    shift_h: number
    leave_at: string
    route: number
    reason: string
    severe_mi: number
    no_travel_mi: number
  }
  heatmap: {
    bounds: [number, number, number, number]
    nx: number
    ny: number
    step_deg: number
    buffer_mi: number
    start: string
    frames: HeatmapFrame[]
  }
}

export interface PlanInput {
  origin: Place
  destination: Place
  departure: string
  load_lb: number
  interval_mi: 10 | 25 | 50
  driven_today_h: number
  include_rests: boolean
  scenario: 'live' | 'demo-storm'
}

export interface DriveAlert {
  id: string
  level: 'info' | 'caution' | 'warning' | 'danger'
  title: string
  detail: string
  speak: string
}

export interface DriveStatus {
  mile: number
  miles_left: number
  risk_now: Risk
  hazard: null | {
    start_mile: number
    end_mile: number
    miles_away: number
    minutes_away: number
    eta: string
    risk: Risk
    what: string
  }
  action: {
    kind: 'continue' | 'caution' | 'stop' | 'rest'
    text: string
    stop: Stop | null
    wait_h: number | null
  }
  alerts: DriveAlert[]
  next_rest: null | { kind: 'break' | 'reset'; duration_h: number; in_h: number; due_mile: number; text: string; stop: Stop | null }
  ahead: { mile: number; eta: string; risk: Risk }[]
  refreshed: boolean
}
