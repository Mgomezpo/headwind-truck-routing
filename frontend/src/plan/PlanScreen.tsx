import { useState } from 'react'
import type { Plan, PlanInput } from '../api/types'
import { clock, lb, shortPlace } from '../lib/format'
import { TripMap, type HeatLayer, type Theme } from '../map/TripMap'
import { Icon } from '../ui/Icon'
import { PlanForm } from './PlanForm'
import { RouteTicket } from './RouteTicket'
import { TimeSlider } from './TimeSlider'
import { Verdict } from './Verdict'

interface Props {
  input: PlanInput | null
  plan: Plan | null
  savedAt: string | null
  busy: boolean
  error: string | null
  fieldErrors: Record<string, string[]>
  selected: number
  onSelect: (i: number) => void
  onSubmit: (input: PlanInput) => void
  onDrive: (source: 'simulated' | 'gps') => void
  onShare: () => void
  theme: Theme
  onToggleTheme: () => void
}

export function PlanScreen(p: Props) {
  const { plan } = p
  const [editing, setEditing] = useState(false)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [heat, setHeat] = useState<HeatLayer>('risk')
  const [lastPlan, setLastPlan] = useState<Plan | null>(null)

  // New plan: rewind the scrubber and fold the form away.
  if (plan !== lastPlan) {
    setLastPlan(plan)
    setFrame(0)
    setPlaying(false)
    setEditing(false)
  }

  const showForm = !plan || editing
  return (
    <div className="plan-layout">
      <aside className="sheet" aria-label="Trip">
        <header className="brand">
          <h1>Headwind</h1>
          <span className="brand-tag">Weather-aware truck routing</span>
          <button type="button" className="icon-btn" onClick={p.onToggleTheme} aria-label={`Switch to ${p.theme === 'day' ? 'night' : 'day'} colors`}>
            <Icon name={p.theme === 'day' ? 'moon' : 'sun'} size={20} />
          </button>
        </header>

        {p.savedAt && (
          <p className="callout" role="status">
            Offline. Showing the forecast saved {clock(p.savedAt)}.
          </p>
        )}

        {plan && !editing && (
          <button type="button" className="trip-line" onClick={() => setEditing(true)} aria-label="Edit trip">
            <span>
              <b>
                {shortPlace(plan.request.origin.label)} → {shortPlace(plan.request.destination.label)}
              </b>
              <span>
                {clock(plan.request.departure)} · {lb(plan.request.load_lb)} · every {plan.request.interval_mi} mi
              </span>
            </span>
            <span className="trip-edit">Edit</span>
          </button>
        )}

        {showForm && <PlanForm initial={p.input} busy={p.busy} fieldErrors={p.fieldErrors} onSubmit={p.onSubmit} />}

        {p.error && (
          <p className="callout is-error" role="alert">
            {p.error}
          </p>
        )}

        {plan && (
          <>
            <Verdict plan={plan} onLeaveLater={(iso) => p.input && p.onSubmit({ ...p.input, departure: iso })} />

            <section className="tickets" aria-label="Route options">
              {plan.ranking.map((i) => (
                <RouteTicket
                  key={plan.routes[i].id}
                  route={plan.routes[i]}
                  recommended={i === plan.recommendation.route}
                  selected={i === p.selected}
                  onSelect={() => p.onSelect(i)}
                />
              ))}
            </section>

            <div className="sheet-actions">
              <button type="button" className="btn-primary" onClick={() => p.onDrive('simulated')}>
                <Icon name="truck" size={22} /> Simulate this drive
              </button>
              <button type="button" className="btn-secondary" onClick={() => p.onDrive('gps')}>
                <Icon name="locate" size={20} /> Drive with GPS
              </button>
              <button type="button" className="btn-secondary" onClick={p.onShare}>
                <Icon name="share" size={20} /> Share trip
              </button>
            </div>
            <p className="fine">
              Routes: {plan.provider === 'tomtom' ? 'TomTom truck routing' : 'OpenStreetMap (OSRM), truck speed capped at 65 mph'}.
              Weather: Open-Meteo hourly forecast. Rests follow the 8-hour break and 11-hour driving limits.
            </p>
          </>
        )}
      </aside>

      <main className="stage">
        <TripMap
          plan={plan}
          selected={p.selected}
          onSelect={p.onSelect}
          frame={frame}
          heat={heat}
          theme={p.theme}
          padding={{ top: 40, left: 40, right: 64, bottom: 150 }}
        />
        {plan && (
          <TimeSlider
            plan={plan}
            frame={frame}
            onFrame={setFrame}
            playing={playing}
            onPlaying={setPlaying}
            layer={heat}
            onLayer={setHeat}
          />
        )}
        {!plan && !p.busy && (
          <div className="stage-empty">
            <p>Enter a trip to see three routes, the weather you will meet on each, and where it turns bad.</p>
          </div>
        )}
        {p.busy && (
          <div className="stage-busy" role="status">
            <span className="spinner" aria-hidden /> Sampling the weather along three routes…
          </div>
        )}
      </main>
    </div>
  )
}
