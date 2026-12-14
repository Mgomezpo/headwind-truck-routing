// The map. Imperative MapLibre behind a small declarative surface: the
// parent says which plan, which route, which hour and which theme; this
// component keeps the sources in step.

import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, ImageSource, Map as MLMap, MapLayerMouseEvent } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 looks for its worker next to its own module, which bundlers
// move. Let Vite bundle the worker and hand MapLibre the URL.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useMemo, useRef } from 'react'

maplibregl.setWorkerUrl(workerUrl)
import type { Plan, RouteResult } from '../api/types'
import { cumulative, pointAt, slice, type LonLat } from '../lib/geo'
import { corners, rampFor, renderFrames, type Layer } from '../lib/heatmap'
import { RISK_MAP_COLORS, riskSpans } from '../lib/risk'
import { frameTime, mileAtTime, routeLetter } from '../lib/trip'
import { checkpointPopup } from './popup'

export type Theme = 'day' | 'night'
export type HeatLayer = Layer | 'off'

const STYLE: Record<Theme, string> = {
  day: 'https://tiles.openfreemap.org/styles/positron',
  night: 'https://tiles.openfreemap.org/styles/dark',
}

interface Props {
  plan: Plan | null
  selected: number
  onSelect?: (i: number) => void
  frame: number
  heat: HeatLayer
  theme: Theme
  /** Drive mode: the truck's live mile on the selected route. */
  liveMile?: number | null
  /** Drive mode: keep the truck in view. */
  follow?: boolean
  padding?: maplibregl.PaddingOptions
}

type FC = FeatureCollection
const empty: FC = { type: 'FeatureCollection', features: [] }

export function TripMap({ plan, selected, onSelect, frame, heat, theme, liveMile = null, follow = false, padding }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const ready = useRef(false)
  const trucks = useRef<maplibregl.Marker[]>([])
  const ends = useRef<maplibregl.Marker[]>([])
  const live = useRef<maplibregl.Marker | null>(null)
  const latest = useRef({ plan, selected, frame, heat, theme, liveMile, onSelect, padding })
  latest.current = { plan, selected, frame, heat, theme, liveMile, onSelect, padding }

  const geo = useMemo(() => {
    if (!plan) return null
    return plan.routes.map((r) => {
      const coords = r.geometry as LonLat[]
      return { coords, cum: cumulative(coords) }
    })
  }, [plan])

  const frames = useMemo(() => {
    if (!plan || heat === 'off') return null
    return renderFrames(plan.heatmap, heat, rampFor(heat, theme))
  }, [plan, heat, theme])

  // ---- create once ----
  useEffect(() => {
    if (!box.current) return
    const m = new maplibregl.Map({
      container: box.current,
      style: STYLE[latest.current.theme],
      center: [-98.5, 39.5],
      zoom: 3.4,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    })
    m.touchZoomRotate.disableRotation()
    // Center the US in the part of the map no card covers.
    if (latest.current.padding) m.setPadding(latest.current.padding)
    // The forecast scrubber owns the top edge and the co-driver the bottom-right
    // corner, so credits sit bottom-left and zoom sits above the co-driver.
    m.addControl(new maplibregl.AttributionControl({
        compact: true,
        customAttribution: 'Weather <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>',
      }), 'bottom-left')
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    // Credits start folded into the (i) button, as in maps apps.
    m.once('load', () => box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    m.on('style.load', () => {
      addLayers(m)
      ready.current = true
      syncRef.current()
    })
    m.on('click', 'routes-other', (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id
      if (id !== undefined) latest.current.onSelect?.(Number(id))
    })
    m.on('click', 'checkpoints', (e: MapLayerMouseEvent) => {
      const f = e.features?.[0]
      const { plan: p, selected: s } = latest.current
      if (!f || !p) return
      const cp = p.routes[s].checkpoints[Number(f.properties?.i)]
      new maplibregl.Popup({ className: 'ticket-popup', maxWidth: '260px', offset: 10 })
        .setLngLat(cp.coord)
        .setDOMContent(checkpointPopup(cp))
        .addTo(m)
    })
    for (const layer of ['routes-other', 'checkpoints']) {
      m.on('mouseenter', layer, () => (m.getCanvas().style.cursor = 'pointer'))
      m.on('mouseleave', layer, () => (m.getCanvas().style.cursor = ''))
    }
    map.current = m
    return () => {
      ready.current = false
      m.remove()
      map.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- theme: swap the base style, layers come back on style.load ----
  const lastTheme = useRef(theme)
  useEffect(() => {
    const m = map.current
    if (!m || lastTheme.current === theme) return
    lastTheme.current = theme
    ready.current = false
    m.setStyle(STYLE[theme], { diff: false })
  }, [theme])

  // ---- data ----
  function sync() {
    const m = map.current
    if (!m || !ready.current) return
    const { plan: p, selected: s, theme: t } = latest.current
    const colors = RISK_MAP_COLORS[t]
    for (let i = 0; i < 5; i++) m.setPaintProperty(`sel-${i}`, 'line-color', colors[i])
    m.setPaintProperty('sel-4-strike', 'line-color', t === 'day' ? '#ffffff' : '#202124')
    m.setPaintProperty('sel-casing', 'line-color', t === 'day' ? '#ffffff' : '#0b0c0d')
    m.setPaintProperty('routes-other', 'line-color', t === 'day' ? '#9aa0a6' : '#7a8087')

    if (!p || !geo) {
      for (const id of ['routes', 'spans', 'checkpoints', 'stops', 'rests']) (m.getSource(id) as GeoJSONSource).setData(empty)
      return
    }
    const route = p.routes[s]
    const g = geo[s]
    ;(m.getSource('routes') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: p.routes.map((r, i) => ({
        type: 'Feature',
        properties: { id: i, selected: i === s },
        geometry: { type: 'LineString', coordinates: r.geometry },
      })),
    })
    ;(m.getSource('spans') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: riskSpans(route).map((sp) => ({
        type: 'Feature',
        properties: { risk: sp.risk },
        geometry: { type: 'LineString', coordinates: slice(g.coords, g.cum, sp.from, sp.to) },
      })),
    })
    ;(m.getSource('checkpoints') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: route.checkpoints.map((c, i) => ({
        type: 'Feature',
        properties: { i, risk: c.risk },
        geometry: { type: 'Point', coordinates: c.coord },
      })),
    })
    ;(m.getSource('stops') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: route.stops.map((st) => ({
        type: 'Feature',
        properties: { name: st.name },
        geometry: { type: 'Point', coordinates: [st.lon, st.lat] },
      })),
    })
    ;(m.getSource('rests') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: route.rests.map((r) => ({
        type: 'Feature',
        properties: { kind: r.kind },
        geometry: { type: 'Point', coordinates: r.coord },
      })),
    })
    m.setPaintProperty('checkpoints', 'circle-color', ['match', ['get', 'risk'], 0, colors[0], 1, colors[1], 2, colors[2], 3, colors[3], colors[4]])
    syncHeat()
    syncTrucks()
    syncEnds()
  }

  function syncHeat() {
    const m = map.current
    const { plan: p, frame: k } = latest.current
    if (!m || !ready.current) return
    const src = m.getSource('heat') as ImageSource | undefined
    if (!p || !frames || !frames.length) {
      if (m.getLayer('heat')) m.setLayoutProperty('heat', 'visibility', 'none')
      return
    }
    const url = frames[Math.min(k, frames.length - 1)]
    const coordinates = corners(p.heatmap)
    if (!src) {
      m.addSource('heat', { type: 'image', url, coordinates })
      m.addLayer(
        {
          id: 'heat',
          type: 'raster',
          source: 'heat',
          paint: { 'raster-opacity': 0.85, 'raster-resampling': 'linear', 'raster-fade-duration': 0 },
        },
        'routes-other',
      )
    } else {
      src.updateImage({ url, coordinates })
      m.setLayoutProperty('heat', 'visibility', 'visible')
    }
  }

  function syncTrucks() {
    const m = map.current
    const { plan: p, selected: s, frame: k, liveMile: lm } = latest.current
    trucks.current.forEach((t) => t.remove())
    trucks.current = []
    live.current?.remove()
    live.current = null
    if (!m || !p || !geo) return
    if (lm !== null && lm !== undefined) {
      const at = pointAt(geo[s].coords, geo[s].cum, lm)
      live.current = new maplibregl.Marker({ element: truckEl('', true, at.bearing), rotationAlignment: 'map' })
        .setLngLat(at.point)
        .addTo(m)
      return
    }
    const t = frameTime(p, k)
    p.routes.forEach((r: RouteResult, i) => {
      const mile = mileAtTime(r, t)
      // At the start every truck sits on the origin pin; show them once they move.
      if (mile === null || mile < 1) return
      const at = pointAt(geo[i].coords, geo[i].cum, mile)
      const el = truckEl(routeLetter(r), i === s, 0)
      el.addEventListener('click', () => latest.current.onSelect?.(i))
      trucks.current.push(new maplibregl.Marker({ element: el }).setLngLat(at.point).addTo(m))
    })
  }

  function syncEnds() {
    const m = map.current
    const { plan: p } = latest.current
    ends.current.forEach((e) => e.remove())
    ends.current = []
    if (!m || !p) return
    const o = p.request.origin
    const d = p.request.destination
    ends.current.push(new maplibregl.Marker({ element: endEl('start', o.label) }).setLngLat([o.lon, o.lat]).addTo(m))
    ends.current.push(new maplibregl.Marker({ element: endEl('end', d.label) }).setLngLat([d.lon, d.lat]).addTo(m))
  }

  const syncRef = useRef(sync)
  syncRef.current = sync

  // Re-sync when inputs change.
  useEffect(sync, [plan, selected, geo, theme]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncHeat, [frame, frames]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(syncTrucks, [frame, liveMile, selected, geo]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fit the whole trip when a new plan arrives.
  useEffect(() => {
    const m = map.current
    if (!m || !plan) return
    const b = new maplibregl.LngLatBounds()
    plan.routes.forEach((r) => r.geometry.forEach((c) => b.extend(c as LonLat)))
    // The map already keeps clear of the cards (setPadding), so only a small margin here.
    m.fitBounds(b, { padding: padding ? 24 : 48, duration: 700, maxZoom: 9 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan])

  // Keep the view clear of the cards that float on the map.
  const padKey = padding ? `${padding.top},${padding.right},${padding.bottom},${padding.left}` : ''
  useEffect(() => {
    if (map.current && padding) map.current.setPadding(padding)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [padKey])

  // Drive mode: follow the truck.
  useEffect(() => {
    const m = map.current
    if (!m || !follow || !geo || liveMile === null || liveMile === undefined) return
    const at = pointAt(geo[selected].coords, geo[selected].cum, liveMile)
    m.easeTo({ center: at.point, zoom: Math.max(m.getZoom(), 8), duration: 600 })
      // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow, liveMile, geo, selected])

  return <div ref={box} className="map-canvas" role="region" aria-label="Route map" />
}

function addLayers(m: MLMap) {
  for (const id of ['routes', 'spans', 'checkpoints', 'stops', 'rests']) m.addSource(id, { type: 'geojson', data: empty })
  m.addLayer({
    id: 'routes-other',
    type: 'line',
    source: 'routes',
    filter: ['!', ['get', 'selected']],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#9aa0a6', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 4, 9, 7], 'line-opacity': 0.9 },
  })
  m.addLayer({
    id: 'sel-casing',
    type: 'line',
    source: 'spans',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 9, 9, 14] },
  })
  const width: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 4, 5, 9, 9]
  m.addLayer({ id: 'sel-0', type: 'line', source: 'spans', filter: ['==', ['get', 'risk'], 0], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#9b9688', 'line-width': width } })
  m.addLayer({ id: 'sel-1', type: 'line', source: 'spans', filter: ['==', ['get', 'risk'], 1], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#e6a800', 'line-width': width } })
  m.addLayer({ id: 'sel-2', type: 'line', source: 'spans', filter: ['==', ['get', 'risk'], 2], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#e07a1f', 'line-width': width, 'line-dasharray': [1.4, 0.6] } })
  m.addLayer({ id: 'sel-3', type: 'line', source: 'spans', filter: ['==', ['get', 'risk'], 3], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#c8102e', 'line-width': width } })
  m.addLayer({ id: 'sel-4', type: 'line', source: 'spans', filter: ['==', ['get', 'risk'], 4], layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': '#1e2124', 'line-width': width } })
  m.addLayer({ id: 'sel-4-strike', type: 'line', source: 'spans', filter: ['==', ['get', 'risk'], 4], layout: { 'line-cap': 'butt' }, paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-dasharray': [2, 2] } })
  m.addLayer({
    id: 'stops',
    type: 'circle',
    source: 'stops',
    minzoom: 5,
    paint: { 'circle-radius': 4, 'circle-color': '#ffffff', 'circle-stroke-color': '#5f6368', 'circle-stroke-width': 1.5 },
  })
  m.addLayer({
    id: 'rests',
    type: 'circle',
    source: 'rests',
    paint: { 'circle-radius': 6, 'circle-color': '#ffc20e', 'circle-stroke-color': '#1f1f1f', 'circle-stroke-width': 2 },
  })
  m.addLayer({
    id: 'checkpoints',
    type: 'circle',
    source: 'checkpoints',
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2, 7, 3.5, 10, 6],
      'circle-color': '#ffffff',
      'circle-stroke-color': '#5f6368',
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 9, 1.5],
    },
  })
}

function truckEl(letter: string, active: boolean, bearing: number): HTMLElement {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = `truck-pin${active ? ' is-active' : ''}${letter ? '' : ' is-live'}`
  el.setAttribute('aria-label', letter ? `Route ${letter} truck at this hour` : 'Your truck')
  el.innerHTML = letter
    ? `<span>${letter}</span>`
    : `<svg viewBox="0 0 24 24" width="22" height="22" style="transform:rotate(${bearing}deg)"><path d="M12 2l7 19-7-4-7 4z" fill="currentColor"/></svg>`
  return el
}

function endEl(kind: 'start' | 'end', label: string): HTMLElement {
  const el = document.createElement('div')
  el.className = `end-pin is-${kind}`
  el.title = label
  return el
}
