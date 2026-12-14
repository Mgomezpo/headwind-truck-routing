import type { Plan, RouteResult } from '../api/types'
import { interp } from './geo'

const H = 3_600_000

/** Time shown by heatmap frame k (frame 0 = the departure hour). */
export function frameTime(plan: Plan, k: number): Date {
  return new Date(new Date(plan.heatmap.start).getTime() + k * H)
}

/** Frame index nearest to a time, clamped to the 0..48 h slider. */
export function frameAt(plan: Plan, t: Date | string): number {
  const k = Math.round((new Date(t).getTime() - new Date(plan.heatmap.start).getTime()) / H)
  return Math.max(0, Math.min(plan.heatmap.frames.length - 1, k))
}

/** Index into a checkpoint's risk_by_hour for a time. Matches the backend: ceil. */
export function windowHour(plan: Plan, t: Date): number {
  return Math.max(0, Math.ceil((t.getTime() - new Date(plan.window.start).getTime()) / H - 1e-9))
}

/**
 * Where a truck that left on schedule would be at time `t`, from the
 * checkpoint ETAs (which include rests). null before departure.
 */
export function mileAtTime(route: RouteResult, t: Date): number | null {
  const times = route.checkpoints.map((c) => new Date(c.eta).getTime())
  if (t.getTime() < times[0]) return null
  return interp(
    times,
    route.checkpoints.map((c) => c.mile),
    t.getTime(),
  )
}

export function recommended(plan: Plan): RouteResult {
  return plan.routes[plan.recommendation.route]
}

/** "A", "B", "C" from "Route A · I-80, I-25". */
export function routeLetter(route: RouteResult): string {
  return /Route (\w)/.exec(route.name)?.[1] ?? String(route.id + 1)
}

/** "I-80, I-25" from "Route A · I-80, I-25". */
export function routeRoads(route: RouteResult): string {
  return route.name.split('·')[1]?.trim() ?? ''
}
