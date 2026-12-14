// Drive mode state: where the truck is (simulated or GPS), the clock, the
// driver's hours, and the latest status from the API. New alerts are
// chimed and spoken once each.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchDriveStatus } from '../api/client'
import type { DriveAlert, DriveStatus, Plan, RouteResult } from '../api/types'
import { chime, keepAwake, speak } from '../lib/cab'
import { cumulative, interp, project, type LonLat } from '../lib/geo'

export type Source = 'simulated' | 'gps'
export const SIM_SPEEDS = [60, 240, 900] as const // x real time

const STATUS_EVERY_MS = 2500
const REFRESH_FORECAST_EVERY_MS = 10 * 60_000
const OFF_ROUTE_MI = 1.0

interface Options {
  plan: Plan
  route: RouteResult
  source: Source
}

export function useDrive({ plan, route, source }: Options) {
  const coords = route.geometry as LonLat[]
  const cum = useMemo(() => cumulative(coords), [coords])
  // Driving-hours profile, to advance the simulated truck at its real pace.
  const miles = useMemo(() => route.checkpoints.map((c) => c.mile), [route])
  const driveH = useMemo(() => route.checkpoints.map((c) => c.drive_h), [route])

  const departure = useMemo(() => new Date(plan.request.departure), [plan])
  const [mile, setMile] = useState(0)
  const [now, setNow] = useState(() => (source === 'simulated' ? departure : new Date()))
  const [speed, setSpeed] = useState<(typeof SIM_SPEEDS)[number]>(SIM_SPEEDS[1])
  const [paused, setPaused] = useState(false)
  const [restingUntil, setRestingUntil] = useState<Date | null>(null)
  const [hours, setHours] = useState({ today: plan.request.driven_today_h, sinceBreak: plan.request.driven_today_h })
  const [status, setStatus] = useState<DriveStatus | null>(null)
  const [offRoute, setOffRoute] = useState(false)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const [banner, setBanner] = useState<DriveAlert | null>(null)

  const spoken = useRef(new Set<string>())
  const holdRef = useRef<{ name: string; mile: number; wait: number } | null>(null)
  const parked = useRef(new Map<string, number>())
  const lastRefresh = useRef(Date.now())
  const mutedRef = useRef(muted)
  mutedRef.current = muted

  // Screen stays on for the whole drive.
  useEffect(() => {
    let release = () => {}
    void keepAwake().then((r) => (release = r))
    return () => release()
  }, [])

  // ---- Simulated truck: advance along the drive-time profile. ----
  useEffect(() => {
    if (source !== 'simulated' || paused) return
    const tickMs = 250
    const id = window.setInterval(() => {
      const dtH = (tickMs / 3_600_000) * speed
      setNow((t) => new Date(t.getTime() + dtH * 3_600_000))
      if (restingUntil) return
      const hold = holdRef.current
      setMile((m) => {
        const h = interp(miles, driveH, m) + dtH
        const next = Math.min(route.distance_mi, interp(driveH, miles, h))
        // The simulated driver pulls into the recommended stop instead of driving past it.
        return hold && m <= hold.mile && next > hold.mile ? hold.mile : next
      })
      setHours((x) => ({ today: x.today + dtH, sinceBreak: x.sinceBreak + dtH }))
    }, tickMs)
    return () => window.clearInterval(id)
  }, [source, paused, speed, restingUntil, miles, driveH, route.distance_mi])

  // Simulation: park at the recommended stop and wait out the weather
  // (at most twice at the same stop, then the driver moves on).
  useEffect(() => {
    const hold = holdRef.current
    if (source !== 'simulated' || !hold || restingUntil || mile < hold.mile - 0.05) return
    const times = parked.current.get(hold.name) ?? 0
    if (times >= 2) {
      holdRef.current = null
      return
    }
    parked.current.set(hold.name, times + 1)
    holdRef.current = null
    setRestingUntil(new Date(now.getTime() + Math.max(0.5, hold.wait) * 3_600_000))
    setHours((h) => ({ ...h, sinceBreak: 0 }))
    setBanner({
      id: `parked-${hold.name}-${times}`,
      level: 'info',
      title: `Parked at ${hold.name}`,
      detail: `Waiting about ${Math.round(hold.wait * 10) / 10} h for the weather ahead to clear.`,
      speak: '',
    })
  }, [source, mile, now, restingUntil])

  // End a simulated rest when the clock passes it.
  useEffect(() => {
    if (restingUntil && now >= restingUntil) setRestingUntil(null)
  }, [now, restingUntil])

  // The simulated driver obeys hours of service: 30 min off after 8 h of
  // driving, 10 h off after 11 h.
  useEffect(() => {
    if (source !== 'simulated' || restingUntil) return
    if (hours.today >= 11) {
      setRestingUntil(new Date(now.getTime() + 10 * 3_600_000))
      setHours({ today: 0, sinceBreak: 0 })
    } else if (hours.sinceBreak >= 8) {
      setRestingUntil(new Date(now.getTime() + 0.5 * 3_600_000))
      setHours((h) => ({ ...h, sinceBreak: 0 }))
    }
  }, [source, hours, now, restingUntil])

  // ---- Real GPS. ----
  useEffect(() => {
    if (source !== 'gps') return
    if (!('geolocation' in navigator)) {
      setGpsError('This device has no GPS access.')
      return
    }
    let last: number | undefined
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null)
        const fix: LonLat = [pos.coords.longitude, pos.coords.latitude]
        const p = project(coords, cum, fix, last)
        last = p.mile
        setOffRoute(p.offRouteMi > OFF_ROUTE_MI)
        setMile(p.mile)
        setNow(new Date(pos.timestamp))
      },
      (err) => setGpsError(err.code === err.PERMISSION_DENIED ? 'Location is blocked. Allow it to use live GPS.' : 'Waiting for GPS…'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [source, coords, cum])

  // ---- Ask the API what's ahead. ----
  const latest = useRef({ mile, now, hours })
  latest.current = { mile, now, hours }

  useEffect(() => {
    const ctrl = new AbortController()
    const ask = async () => {
      const { mile: m, now: t, hours: h } = latest.current
      // Fresh forecasts only for real trips; a simulated storm would vanish.
      const refresh =
        plan.scenario === 'live' && source === 'gps' && Date.now() - lastRefresh.current > REFRESH_FORECAST_EVERY_MS
      try {
        const s = await fetchDriveStatus(
          {
            route,
            windowStart: plan.window.start,
            mile: m,
            now: t,
            drivenTodayH: h.today,
            sinceBreakH: h.sinceBreak,
            loadLb: plan.request.load_lb,
            refresh,
          },
          ctrl.signal,
        )
        if (refresh) lastRefresh.current = Date.now()
        setStatus(s)
        const a = s.action
        holdRef.current =
          a.kind === 'stop' && a.stop && a.wait_h && a.stop.mile >= latest.current.mile - 0.05
            ? { name: a.stop.name, mile: a.stop.mile, wait: a.wait_h }
            : null
        // Keep an open banner's numbers current (miles and minutes shrink).
        setBanner((b) => (b ? (s.alerts.find((a) => a.id === b.id) ?? b) : b))
        const fresh = s.alerts.find((a) => !spoken.current.has(a.id))
        if (fresh) {
          spoken.current.add(fresh.id)
          setBanner(fresh)
          if (!mutedRef.current) {
            chime(fresh.level === 'danger' || fresh.level === 'warning')
            window.setTimeout(() => speak(fresh.speak), 450)
          }
        }
      } catch {
        /* keep the last status on screen; the next tick retries */
      }
    }
    void ask()
    const id = window.setInterval(ask, STATUS_EVERY_MS)
    return () => {
      ctrl.abort()
      window.clearInterval(id)
    }
  }, [plan, route, source])

  const takeRest = useCallback(
    (hoursOff: number) => {
      setRestingUntil(new Date(latest.current.now.getTime() + hoursOff * 3_600_000))
      setHours((h) => (hoursOff >= 10 ? { today: 0, sinceBreak: 0 } : { ...h, sinceBreak: 0 }))
      setBanner(null)
    },
    [],
  )

  return {
    mile,
    now,
    status,
    hours,
    speed,
    setSpeed,
    paused,
    setPaused,
    restingUntil,
    takeRest,
    offRoute,
    gpsError,
    muted,
    setMuted,
    banner,
    dismissBanner: () => setBanner(null),
    arrived: mile >= route.distance_mi - 0.05,
    cum,
  }
}
