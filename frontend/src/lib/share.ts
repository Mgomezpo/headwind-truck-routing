// A trip as a URL, so a dispatcher can plan on a laptop and text the link
// to the driver, and the last trip survives a reload with no signal.

import type { Plan, PlanInput } from '../api/types'

const KEY = 'headwind:last-plan'

export function tripToQuery(input: PlanInput): string {
  const p = new URLSearchParams({
    from: `${input.origin.lat.toFixed(5)},${input.origin.lon.toFixed(5)},${input.origin.label}`,
    to: `${input.destination.lat.toFixed(5)},${input.destination.lon.toFixed(5)},${input.destination.label}`,
    leave: input.departure,
    load: String(Math.round(input.load_lb)),
    every: String(input.interval_mi),
    driven: String(input.driven_today_h),
  })
  if (!input.include_rests) p.set('rests', '0')
  if (input.scenario !== 'live') p.set('scenario', input.scenario)
  return p.toString()
}

function parsePlace(v: string | null) {
  if (!v) return null
  const [lat, lon, ...rest] = v.split(',')
  const label = rest.join(',').trim()
  if (!label || Number.isNaN(+lat) || Number.isNaN(+lon)) return null
  return { lat: +lat, lon: +lon, label }
}

export function tripFromQuery(search: string): PlanInput | null {
  const p = new URLSearchParams(search)
  const origin = parsePlace(p.get('from'))
  const destination = parsePlace(p.get('to'))
  const leave = p.get('leave')
  if (!origin || !destination || !leave) return null
  const every = Number(p.get('every'))
  return {
    origin,
    destination,
    departure: leave,
    load_lb: Number(p.get('load') ?? 0),
    interval_mi: every === 10 || every === 50 ? every : 25,
    driven_today_h: Number(p.get('driven') ?? 0),
    include_rests: p.get('rests') !== '0',
    scenario: p.get('scenario') === 'demo-storm' ? 'demo-storm' : 'live',
  }
}

export function savePlan(plan: Plan): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ savedAt: new Date().toISOString(), plan }))
  } catch {
    /* storage full or blocked: offline copy is a nicety */
  }
}

export function loadPlan(): { savedAt: string; plan: Plan } | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}
