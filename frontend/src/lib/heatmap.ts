// Turns the backend's corridor lattice into tiny images, one per forecast
// hour. Each lattice cell is one pixel; MapLibre's linear raster resampling
// does the smooth interpolation on the GPU, so changing hour is a texture
// swap, not a redraw.

import type { Plan } from '../api/types'

export type Layer = 'risk' | 'wind' | 'precip'
type RGBA = [number, number, number, number]

/** Colour stops: [value, rgba]. Values between stops are interpolated. */
export type Ramp = [number, RGBA][]

export function sample(ramp: Ramp, v: number): RGBA {
  if (v <= ramp[0][0]) return ramp[0][1]
  for (let i = 1; i < ramp.length; i++) {
    const [x1, c1] = ramp[i]
    const [x0, c0] = ramp[i - 1]
    if (v <= x1) {
      const t = (v - x0) / (x1 - x0)
      return c0.map((c, k) => Math.round(c + (c1[k] - c) * t)) as RGBA
    }
  }
  return ramp[ramp.length - 1][1]
}

/** Ramps on the risk bands of each measure, so the map and the rules agree. */
export function rampFor(layer: Layer, theme: 'day' | 'night'): Ramp {
  const none: RGBA = [0, 0, 0, 0]
  const y: RGBA = [255, 194, 14, 120]
  const o: RGBA = theme === 'day' ? [224, 122, 31, 155] : [255, 143, 46, 165]
  const r: RGBA = theme === 'day' ? [200, 16, 46, 175] : [255, 77, 94, 185]
  const k: RGBA = theme === 'day' ? [30, 33, 36, 200] : [241, 236, 223, 190]
  if (layer === 'risk') return [[0.6, none], [1, y], [2, o], [3, r], [4, k]]
  if (layer === 'wind') return [[15, none], [25, y], [35, o], [45, r], [55, k]]
  return [[0.04, none], [0.1, y], [0.25, o], [0.5, r], [1, k]]
}

/** Scale each layer's raw value to the ramp's domain. */
const DOMAIN: Record<Layer, (v: number) => number> = {
  risk: (v) => v / 10, // backend sends level*10 (0..49) -> 0..4.9
  wind: (v) => v, // mph
  precip: (v) => v / 100, // hundredths of an inch -> in/hr
}

export function renderFrames(heatmap: Plan['heatmap'], layer: Layer, ramp: Ramp): string[] {
  const { nx, ny, frames } = heatmap
  const canvas = document.createElement('canvas')
  canvas.width = nx
  canvas.height = ny
  const ctx = canvas.getContext('2d')
  if (!ctx) return []
  const scale = DOMAIN[layer]
  return frames.map((frame) => {
    const img = ctx.createImageData(nx, ny)
    const values = frame[layer]
    for (let i = 0; i < values.length; i++) {
      const v = values[i]
      // Lattice rows run south -> north; image rows run top (north) -> down.
      const row = Math.floor(i / nx)
      const col = i % nx
      const p = ((ny - 1 - row) * nx + col) * 4
      const [r, g, b, a] = v === null ? [0, 0, 0, 0] : sample(ramp, scale(v))
      img.data[p] = r
      img.data[p + 1] = g
      img.data[p + 2] = b
      img.data[p + 3] = a
    }
    ctx.putImageData(img, 0, 0)
    return canvas.toDataURL('image/png')
  })
}

/** Image corners for a MapLibre image source: TL, TR, BR, BL. */
export function corners(heatmap: Plan['heatmap']): [[number, number], [number, number], [number, number], [number, number]] {
  const [w, s, e, n] = heatmap.bounds
  return [
    [w, n],
    [e, n],
    [e, s],
    [w, s],
  ]
}
