import type { DriveStatus, Place, Plan, PlanInput, RouteResult } from './types'

const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  readonly fields: Record<string, string[]>
  constructor(message: string, fields: Record<string, string[]> = {}) {
    super(message)
    this.fields = fields
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}/api/${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError("Can't reach Headwind. Check your signal and try again.")
  }
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (typeof body?.error === 'string') throw new ApiError(body.error)
    const fields: Record<string, string[]> = {}
    for (const [k, v] of Object.entries(body ?? {})) fields[k] = Array.isArray(v) ? v.map(String) : [String(v)]
    const first = Object.values(fields)[0]?.[0]
    throw new ApiError(first ?? `Request failed (${res.status}).`, fields)
  }
  return body as T
}

export interface Health {
  ok: boolean
  copilot?: boolean
}

export function fetchHealth(signal?: AbortSignal): Promise<Health> {
  return request<Health>('health', { signal })
}

export function searchPlaces(q: string, signal?: AbortSignal): Promise<{ results: Place[] }> {
  return request(`places?q=${encodeURIComponent(q)}`, { signal })
}

export function fetchPlan(input: PlanInput, signal?: AbortSignal): Promise<Plan> {
  return request('plan', { method: 'POST', body: JSON.stringify(input), signal })
}

/** Plain-words trip facts the co-driver may repeat. */
export interface CopilotContext {
  origin: string
  destination: string
  route: string
  miles_left?: number | null
  risk_now?: string
  coming_up?: string
  do_this?: string
  drive_left?: string
}

export interface CopilotSecret {
  value: string
  expires_at: number | null
  model: string
  /** The longest one call may run, set by the server to cap spending. */
  max_call_s?: number
}

export function fetchCopilotSecret(ctx: CopilotContext, signal?: AbortSignal): Promise<CopilotSecret> {
  return request('copilot/session', { method: 'POST', body: JSON.stringify(ctx), signal })
}

export interface DriveQuery {
  route: RouteResult
  windowStart: string
  mile: number
  now: Date
  drivenTodayH: number
  sinceBreakH: number
  loadLb: number
  refresh: boolean
}

export function fetchDriveStatus(q: DriveQuery, signal?: AbortSignal): Promise<DriveStatus> {
  return request('drive/status', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      checkpoints: q.route.checkpoints.map((c) => ({
        mile: c.mile,
        drive_h: c.drive_h,
        risk_by_hour: c.risk_by_hour,
        coord: c.coord,
      })),
      stops: q.route.stops.map(({ name, kind, mile, lon, lat }) => ({ name, kind, mile, lon, lat })),
      window_start: q.windowStart,
      mile: q.mile,
      now: q.now.toISOString(),
      driven_today_h: q.drivenTodayH,
      since_break_h: q.sinceBreakH,
      load_lb: q.loadLb,
      refresh: q.refresh,
    }),
  })
}
