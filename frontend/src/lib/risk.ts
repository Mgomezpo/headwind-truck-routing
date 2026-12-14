import type { Checkpoint, Risk, RouteResult } from '../api/types'

export const RISK_NAMES = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'] as const

/** Risk colours for MapLibre (it can't read CSS variables). */
export const RISK_MAP_COLORS = {
  day: ['#1a73e8', '#f9ab00', '#e8710a', '#d93025', '#202124'],
  night: ['#8ab4f8', '#fdd663', '#fcad70', '#f28b82', '#e8eaed'],
} as const

export function riskName(r: number): string {
  return RISK_NAMES[Math.max(0, Math.min(4, Math.round(r)))]
}

/** What drove the risk, in words a driver uses. */
export function driverWords(cp: Checkpoint): string {
  const w = cp.weather
  if (cp.driver === 'wind') {
    const gust = w.gust_mph > w.wind_mph + 5 ? `, gusts ${Math.round(w.gust_mph)}` : ''
    return `Wind ${Math.round(w.wind_mph)} mph${gust}${cp.load_adjusted ? ', worse with this load' : ''}`
  }
  if (cp.driver === 'snow') return `Snow ${w.snow_in_hr.toFixed(1)} in/hr`
  return `Rain ${w.rain_in_hr.toFixed(2)} in/hr`
}

export interface Span {
  from: number
  to: number
  risk: Risk
}

/**
 * Each checkpoint covers half the gap to its neighbours (the same rule the
 * backend uses to count miles by risk). Adjacent equal spans are merged.
 */
export function riskSpans(route: RouteResult, levels?: Risk[]): Span[] {
  const cps = route.checkpoints
  const spans: Span[] = []
  cps.forEach((cp, i) => {
    const from = i === 0 ? 0 : (cps[i - 1].mile + cp.mile) / 2
    const to = i === cps.length - 1 ? route.distance_mi : (cp.mile + cps[i + 1].mile) / 2
    const risk = levels ? levels[i] : cp.risk
    const last = spans[spans.length - 1]
    if (last && last.risk === risk) last.to = to
    else spans.push({ from, to, risk })
  })
  return spans
}

/** Risk of a checkpoint at forecast hour `h` from the window start. */
export function riskAtHour(cp: Checkpoint, h: number): Risk {
  const s = cp.risk_by_hour
  if (!s) return cp.risk
  return Number(s[Math.max(0, Math.min(s.length - 1, h))]) as Risk
}
