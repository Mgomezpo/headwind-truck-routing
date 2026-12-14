// Geometry on [lon, lat] polylines, in miles. Mirrors backend/routing/geo.py.

export type LonLat = [number, number]
const R_MI = 3958.7613
const rad = (d: number) => (d * Math.PI) / 180

export function haversine(a: LonLat, b: LonLat): number {
  const dLat = rad(b[1] - a[1])
  const dLon = rad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2
  return 2 * R_MI * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function cumulative(coords: LonLat[]): number[] {
  const out = [0]
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + haversine(coords[i - 1], coords[i]))
  return out
}

/** Point `mile` miles along the line, plus the heading there (degrees). */
export function pointAt(coords: LonLat[], cum: number[], mile: number): { point: LonLat; bearing: number } {
  const total = cum[cum.length - 1]
  const m = Math.min(Math.max(mile, 0), total)
  let lo = 0
  let hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= m) lo = mid
    else hi = mid
  }
  const seg = cum[hi] - cum[lo]
  const t = seg === 0 ? 0 : (m - cum[lo]) / seg
  const a = coords[lo]
  const b = coords[hi]
  return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bearing: bearing(a, b) }
}

export function bearing(a: LonLat, b: LonLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]))
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]))
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

/**
 * Snap a GPS fix onto the route: the mile of the nearest point, and how far
 * off the route the truck is. Searches only near the last known mile so a
 * route that doubles back can't make the truck jump ahead.
 */
export function project(
  coords: LonLat[],
  cum: number[],
  fix: LonLat,
  nearMile?: number,
): { mile: number; offRouteMi: number } {
  let best = { mile: 0, offRouteMi: Infinity }
  for (let i = 0; i < coords.length - 1; i++) {
    if (nearMile !== undefined && (cum[i + 1] < nearMile - 30 || cum[i] > nearMile + 60)) continue
    const a = coords[i]
    const b = coords[i + 1]
    // Local equirectangular projection is plenty at segment scale.
    const k = Math.cos(rad((a[1] + b[1]) / 2))
    const ax = a[0] * k, ay = a[1], bx = b[0] * k, by = b[1], px = fix[0] * k, py = fix[1]
    const dx = bx - ax, dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
    const q: LonLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    const d = haversine(fix, q)
    if (d < best.offRouteMi) best = { mile: cum[i] + (cum[i + 1] - cum[i]) * t, offRouteMi: d }
  }
  return best
}

/** The part of the line between two miles, endpoints interpolated. */
export function slice(coords: LonLat[], cum: number[], from: number, to: number): LonLat[] {
  const out: LonLat[] = [pointAt(coords, cum, from).point]
  for (let i = 0; i < coords.length; i++) if (cum[i] > from && cum[i] < to) out.push(coords[i])
  out.push(pointAt(coords, cum, to).point)
  return out
}

/** Linear interpolation over sorted xs (clamped at the ends). */
export function interp(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0]
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1]
  let i = 0
  while (xs[i + 1] < x) i++
  const span = xs[i + 1] - xs[i]
  return ys[i] + (span === 0 ? 0 : ((x - xs[i]) / span) * (ys[i + 1] - ys[i]))
}
