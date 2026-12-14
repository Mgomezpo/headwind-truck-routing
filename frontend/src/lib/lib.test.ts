import { describe, expect, it } from 'vitest'
import type { Checkpoint, RouteResult } from '../api/types'
import { cumulative, haversine, interp, pointAt, project, slice, type LonLat } from './geo'
import { riskAtHour, riskSpans } from './risk'
import { tripFromQuery, tripToQuery } from './share'
import { mileAtTime } from './trip'

// A straight east-west line along 40°N, about 53 mi per degree of longitude.
const line: LonLat[] = [
  [-105, 40],
  [-104, 40],
  [-103, 40],
]
const cum = cumulative(line)

function cp(mile: number, risk: number, eta: string, byHour = ''): Checkpoint {
  return {
    mile,
    coord: [0, 0],
    drive_h: mile / 60,
    eta,
    risk: risk as Checkpoint['risk'],
    driver: 'wind',
    load_adjusted: false,
    by_condition: { wind: 0, rain: 0, snow: 0 },
    weather: { wind_mph: 0, gust_mph: 0, rain_in_hr: 0, snow_in_hr: 0 },
    risk_by_hour: byHour,
  }
}

function route(cps: Checkpoint[], distance: number): RouteResult {
  return {
    id: 0,
    name: 'Route A · I-80',
    source: 'osrm',
    distance_mi: distance,
    drive_h: distance / 60,
    travel_h: distance / 60,
    arrival: cps[cps.length - 1].eta,
    geometry: line,
    summary: { miles_by_risk: [0, 0, 0, 0, 0], avg_risk: 0, worst_checkpoint: 0 },
    rests: [],
    checkpoints: cps,
    stops: [],
  }
}

describe('geo', () => {
  it('measures a degree of longitude at 40°N', () => {
    expect(haversine([-105, 40], [-104, 40])).toBeCloseTo(53, 0)
  })

  it('finds the point halfway along', () => {
    const { point } = pointAt(line, cum, cum[2] / 2)
    expect(point[0]).toBeCloseTo(-104, 3)
  })

  it('snaps a GPS fix to the route and reports how far off it is', () => {
    const p = project(line, cum, [-104.5, 40.01])
    expect(p.mile).toBeCloseTo(cum[1] / 2, 0)
    expect(p.offRouteMi).toBeCloseTo(0.69, 1)
  })

  it('slices between two miles with interpolated ends', () => {
    const part = slice(line, cum, 10, cum[2] - 10)
    expect(part).toHaveLength(3)
    expect(part[1]).toEqual([-104, 40])
  })

  it('interpolates and clamps', () => {
    expect(interp([0, 10], [0, 100], 5)).toBe(50)
    expect(interp([0, 10], [0, 100], 20)).toBe(100)
    expect(interp([0, 10], [0, 100], -5)).toBe(0)
  })
})

describe('risk spans', () => {
  it('gives each checkpoint half the gap to its neighbours and merges equal runs', () => {
    const r = route([cp(0, 0, ''), cp(50, 0, ''), cp(100, 3, ''), cp(150, 3, ''), cp(200, 0, '')], 200)
    expect(riskSpans(r)).toEqual([
      { from: 0, to: 75, risk: 0 },
      { from: 75, to: 175, risk: 3 },
      { from: 175, to: 200, risk: 0 },
    ])
  })

  it('reads the hourly risk string and clamps past its end', () => {
    const c = cp(0, 1, '', '0124')
    expect(riskAtHour(c, 2)).toBe(2)
    expect(riskAtHour(c, 99)).toBe(4)
  })
})

describe('trip timing', () => {
  it('places the scheduled truck by checkpoint ETAs', () => {
    const r = route([cp(0, 0, '2026-12-14T10:00:00Z'), cp(60, 0, '2026-12-14T11:00:00Z'), cp(120, 0, '2026-12-14T13:00:00Z')], 120)
    expect(mileAtTime(r, new Date('2026-12-14T09:00:00Z'))).toBeNull()
    expect(mileAtTime(r, new Date('2026-12-14T10:30:00Z'))).toBe(30)
    expect(mileAtTime(r, new Date('2026-12-14T12:00:00Z'))).toBe(90)
    expect(mileAtTime(r, new Date('2026-12-15T00:00:00Z'))).toBe(120)
  })
})

describe('share links', () => {
  it('round-trips a trip, including commas in place names', () => {
    const input = {
      origin: { label: 'Denver, CO', lon: -104.9903, lat: 39.7392 },
      destination: { label: 'Salt Lake City, UT', lon: -111.891, lat: 40.7608 },
      departure: '2026-12-14T13:15:00.000Z',
      load_lb: 42000,
      interval_mi: 10 as const,
      driven_today_h: 2.5,
      include_rests: true,
      scenario: 'demo-storm' as const,
    }
    expect(tripFromQuery(`?${tripToQuery(input)}`)).toEqual(input)
  })

  it('rejects a link with missing places', () => {
    expect(tripFromQuery('?to=1,2,X&leave=2026-12-14T13:15:00Z')).toBeNull()
  })
})
