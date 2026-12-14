import { useEffect, useRef } from 'react'
import type { Plan } from '../api/types'
import { clock } from '../lib/format'
import type { HeatLayer } from '../map/TripMap'
import { Icon } from '../ui/Icon'

const LAYERS: { id: HeatLayer; label: string }[] = [
  { id: 'risk', label: 'Risk' },
  { id: 'wind', label: 'Wind' },
  { id: 'precip', label: 'Rain + snow' },
  { id: 'off', label: 'Off' },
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
  layer: HeatLayer
  onLayer: (l: HeatLayer) => void
}

/** 0-48 h forecast scrubber. Play runs at about 5 frames a second. */
export function TimeSlider({ plan, frame, onFrame, playing, onPlaying, layer, onLayer }: Props) {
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

  // Label hours from the driver's own departure, not from the forecast's top of the hour.
  const t = new Date(new Date(plan.request.departure).getTime() + frame * 3_600_000)
  return (
    <div className="scrubber">
      <div className="scrubber-row">
        <button
          type="button"
          className="icon-btn"
          aria-label={playing ? 'Pause forecast' : 'Play forecast'}
          onClick={() => {
            if (!playing && frame >= last) onFrame(0)
            onPlaying(!playing)
          }}
        >
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </button>
        <label className="scrubber-track">
          <span className="sr-only">Forecast hour</span>
          <input
            type="range"
            min={0}
            max={last}
            step={1}
            value={frame}
            onChange={(e) => {
              onPlaying(false)
              onFrame(Number(e.target.value))
            }}
            aria-valuetext={`${frame} hours after departure, ${clock(t)}`}
          />
        </label>
        <output className="scrubber-time">
          <b>{frame === 0 ? 'Leave' : `+${frame} h`}</b>
          <span>{clock(t)}</span>
        </output>
      </div>
      <div className="scrubber-row is-sub">
        <div className="seg is-small" role="radiogroup" aria-label="Map shading">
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
          <ul className="legend" aria-label="Shading legend">
            {LEGEND[layer].map((name, i) => (
              <li key={name}>
                <i className={`swatch rf-${i + 1}`} />
                {name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
