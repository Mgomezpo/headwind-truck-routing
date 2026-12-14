import { useEffect, useState } from 'react'
import type { Plan, PlanInput } from '../api/types'
import { CopilotDock } from '../copilot/CopilotDock'
import { tripFacts } from '../copilot/facts'
import { clock, lb, shortPlace } from '../lib/format'
import { routeLetter, routeRoads } from '../lib/trip'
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

/** Phones and tablets follow the GPS; a computer plays the trip instead. */
export function hasGps(): boolean {
  return 'geolocation' in navigator && window.matchMedia('(pointer: coarse)').matches
}

export function PlanScreen(p: Props) {
  const { plan } = p
  const [open, setOpen] = useState(true)
  const [editing, setEditing] = useState(false)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [heat, setHeat] = useState<HeatLayer>('risk')
  const [lastPlan, setLastPlan] = useState<Plan | null>(null)

  // New plan: rewind the scrubber, fold the form away, show the answer.
  if (plan !== lastPlan) {
    setLastPlan(plan)
    setFrame(0)
    setPlaying(false)
    setEditing(false)
    setOpen(true)
  }

  useEffect(() => {
    if (!plan) return
    const rec = plan.routes[plan.recommendation.route]
    tripFacts.current = {
      origin: plan.request.origin.label,
      destination: plan.request.destination.label,
      route: `Route ${routeLetter(rec)}, ${routeRoads(rec)}${plan.scenario === 'demo-storm' ? ' (a simulated storm for the demo)' : ''}`,
      miles_left: rec.distance_mi,
      do_this: plan.departure_advice?.reason ?? plan.recommendation.reason,
    }
  }, [plan])

  const showForm = !plan || editing
  const advice = plan?.departure_advice ?? null
  const storm = plan?.scenario === 'demo-storm'
  return (
    <div className={`plan-layout${open ? '' : ' is-collapsed'}`}>
      <aside className="sheet" id="trip-sheet" aria-label="Trip" inert={!open}>
        <header className="brand">
          <h1>Headwind</h1>
          {plan && (
            <button type="button" className="icon-btn" onClick={p.onShare} aria-label="Copy a link to this trip" title="Copy a link to this trip">
              <Icon name="share" size={20} />
            </button>
          )}
          <button type="button" className="icon-btn" onClick={p.onToggleTheme} aria-label={`Switch to ${p.theme === 'day' ? 'night' : 'day'} colors`}>
            <Icon name={p.theme === 'day' ? 'moon' : 'sun'} size={20} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Hide the trip panel" aria-controls="trip-sheet" aria-expanded>
            <Icon name="menu" size={20} />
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
                {clock(plan.request.departure)} · {lb(plan.request.load_lb)}
                {storm && (
                  <em className="chip" title="The weather on this trip is made up to show how Headwind handles a storm.">
                    Demo storm
                  </em>
                )}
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
              {advice && <h3 className="tickets-note">If you leave at {clock(plan.request.departure)}</h3>}
              {plan.ranking.map((i) => (
                <RouteTicket
                  key={plan.routes[i].id}
                  route={plan.routes[i]}
                  stamp={i === plan.recommendation.route ? (advice ? 'Safest now' : 'Recommended') : null}
                  selected={i === p.selected}
                  onSelect={() => p.onSelect(i)}
                />
              ))}
            </section>

            <div className="sheet-actions">
              <button type="button" className="btn-primary" onClick={() => p.onDrive(hasGps() ? 'gps' : 'simulated')}>
                <Icon name="truck" size={22} /> Drive Route {routeLetter(plan.routes[p.selected])} now
              </button>
            </div>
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
          padding={{ top: 140, left: 40, right: 64, bottom: 40 }}
        />
        <div className="stage-top">
          {!open && (
            <button type="button" className="icon-btn map-menu" onClick={() => setOpen(true)} aria-label="Show the trip panel" aria-controls="trip-sheet" aria-expanded={false}>
              <Icon name="menu" size={22} />
            </button>
          )}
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
        </div>
        {!plan && !p.busy && (
          <div className="stage-empty">
            <p>Enter a trip to see three routes, the weather you will meet on each, and where it turns bad.</p>
          </div>
        )}
        {p.busy && (
          <div className="stage-busy" role="status">
            <span className="spinner" aria-hidden /> Checking the weather along three routes…
          </div>
        )}
      </main>
      <CopilotDock />
    </div>
  )
}
