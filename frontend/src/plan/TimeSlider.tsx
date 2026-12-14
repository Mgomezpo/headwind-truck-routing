import { useEffect, useRef, useState } from 'react'
import type { Plan } from '../api/types'
import { clock } from '../lib/format'
import type { HeatLayer } from '../map/TripMap'
import { Icon } from '../ui/Icon'

const LAYERS: { id: HeatLayer; label: string }[] = [
  { id: 'risk', label: 'Risk' },
  { id: 'wind', label: 'Wind' },
  { id: 'precip', label: 'Rain + snow' },
  { id: 'off', label: 'None' },
]

const LEGEND: Record<Exclude<HeatLayer, 'off'>, string[]> = {
  risk: ['Moderate', 'High', 'Severe', 'No Travel'],
  wind: ['25 mph', '35', '45', '55+'],
  precip: ['0.10 in/hr', '0.25', '0.50', '1.00+'],
}

interface Props {
  plan: Plan
  frame: number
  onFrame: (k: number) => void
  playing: boolean
  onPlaying: (p: boolean) => void
}

/** The forecast as a single row: play, drag, and the hour it shows. */
export function TimeSlider({ plan, frame, onFrame, playing, onPlaying }: Props) {
  const last = plan.heatmap.frames.length - 1
  const frameRef = useRef(frame)
  frameRef.current = frame

  useEffect(() => {
    if (!playing) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const id = window.setInterval(() => {
      const next = frameRef.current + 1
      if (next > last) {
        onPlaying(false)
        return
      }
      onFrame(next)
    }, reduce ? 600 : 200)
    return () => window.clearInterval(id)
  }, [playing, last, onFrame, onPlaying])

  // Hours count from the driver's own departure.
  const t = new Date(new Date(plan.request.departure).getTime() + frame * 3_600_000)
  return (
    <div className="scrubber">
      <button
        type="button"
        className="scrubber-play"
        aria-label={playing ? 'Pause the forecast' : 'Play the forecast'}
        onClick={() => {
          if (!playing && frame >= last) onFrame(0)
          onPlaying(!playing)
        }}
      >
        <Icon name={playing ? 'pause' : 'play'} size={18} />
      </button>
      <label className="scrubber-track">
        <span className="sr-only">Forecast hour</span>
        <input
          name="forecast-hour"
          type="range"
          min={0}
          max={last}
          step={1}
          value={frame}
          onChange={(e) => {
            onPlaying(false)
            onFrame(Number(e.target.value))
          }}
          aria-valuetext={`${frame} hours after you leave, ${clock(t)}`}
        />
      </label>
      <output className="scrubber-time">
        <b>{frame === 0 ? 'Leave' : `+${frame} h`}</b> {clock(t)}
      </output>
    </div>
  )
}

/** Round map button that opens the weather layer choice and its legend. */
export function LayersButton({ layer, onLayer }: { layer: HeatLayer; onLayer: (l: HeatLayer) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <div className="layers" ref={box}>
      <button
        type="button"
        className="fab"
        aria-expanded={open}
        aria-label="Weather shown on the map"
        title="Weather shown on the map"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="layers" size={22} />
      </button>
      {open && (
        <div className="layers-card" role="dialog" aria-label="Weather on the map">
          <p className="layers-title">Weather on the map</p>
          <div className="layers-options" role="radiogroup" aria-label="Map shading">
            {LAYERS.map((l) => (
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={layer === l.id}
                className={layer === l.id ? 'is-on' : ''}
                onClick={() => onLayer(l.id)}
              >
                {l.label}
              </button>
            ))}
          </div>
          {layer !== 'off' && (
            <ul className="legend" aria-label="Legend">
              {LEGEND[layer].map((name, i) => (
                <li key={name}>
                  <i className={`swatch rf-${i + 1}`} />
                  {name}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
