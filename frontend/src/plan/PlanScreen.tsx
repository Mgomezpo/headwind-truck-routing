import { useEffect, useState } from 'react'
import type { Plan, PlanInput } from '../api/types'
import { CopilotDock } from '../copilot/CopilotDock'
import { tripFacts } from '../copilot/facts'
import { clock, lb, shortPlace } from '../lib/format'
import { routeLetter, routeRoads } from '../lib/trip'
import { TripMap, type HeatLayer, type Theme } from '../map/TripMap'
import { Icon } from '../ui/Icon'
import { Sheet, usePhone, type Snap } from '../ui/Sheet'
import { PlanForm } from './PlanForm'
import { RouteDetails, RouteRow } from './RouteTicket'
import { LayersButton, TimeSlider } from './TimeSlider'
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
  const phone = usePhone()
  const [open, setOpen] = useState(true)
  const [snap, setSnap] = useState<Snap>('half')
  const [editing, setEditing] = useState(false)
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [heat, setHeat] = useState<HeatLayer>('risk')
  const [lastPlan, setLastPlan] = useState<Plan | null>(null)

  // New plan: rewind the forecast, fold the form away, show the answer.
  if (plan !== lastPlan) {
    setLastPlan(plan)
    setFrame(0)
    setPlaying(false)
    setEditing(false)
    setOpen(true)
    setSnap('half')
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

  function edit() {
    setEditing(true)
    setOpen(true)
    setSnap('full')
  }

  const showForm = !plan || editing
  const advice = plan?.departure_advice ?? null
  const chosen = plan ? plan.routes[p.selected] : null
  const start = () => p.onDrive(hasGps() ? 'gps' : 'simulated')

  const themeBtn = (
    <button type="button" className="icon-btn" onClick={p.onToggleTheme} aria-label={`Switch to ${p.theme === 'day' ? 'night' : 'day'} colors`}>
      <Icon name={p.theme === 'day' ? 'moon' : 'sun'} size={20} />
    </button>
  )

  return (
    <div className={`plan${open ? '' : ' is-collapsed'}`}>
      <Sheet snap={snap} onSnap={setSnap} label="Trip" hidden={!phone && !open}>
        {!phone && (
          <header className="brand">
            <h1 className="brand-name">
              <img src="/headwind-logo.svg" alt="Headwind" className="logo" width={82} height={30} />
            </h1>
            {themeBtn}
            <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Hide the trip panel">
              <Icon name="menu" size={20} />
            </button>
          </header>
        )}

        {p.savedAt && (
          <p className="callout" role="status">
            No signal. Showing the forecast saved at {clock(p.savedAt)}.
          </p>
        )}

        {!phone && plan && !editing && <TripCard plan={plan} onEdit={edit} />}

        {showForm && (
          <>
            {plan && (
              <div className="form-head">
                <h2>Change the trip</h2>
                <button type="button" className="link" onClick={() => setEditing(false)}>
                  Cancel
                </button>
              </div>
            )}
            {!plan && <h2 className="form-title">Plan a trip</h2>}
            <PlanForm initial={p.input} busy={p.busy} fieldErrors={p.fieldErrors} onSubmit={p.onSubmit} />
          </>
        )}

        {p.error && (
          <p className="callout is-error" role="alert">
            {p.error}
          </p>
        )}

        {plan && chosen && !editing && (
          <>
            <Verdict plan={plan} />
            <div className="actions">
              {advice ? (
                <>
                  <button type="button" className="btn-primary" onClick={() => p.input && p.onSubmit({ ...p.input, departure: advice.leave_at })}>
                    <Icon name="clock" size={20} /> Leave at {clock(advice.leave_at, false)}
                  </button>
                  <button type="button" className="btn-secondary" onClick={start}>
                    <Icon name="arrow" size={20} /> Start {routeLetter(chosen)} now
                  </button>
                </>
              ) : (
                <button type="button" className="btn-primary" onClick={start}>
                  <Icon name="arrow" size={20} /> Start Route {routeLetter(chosen)}
                </button>
              )}
              <button type="button" className="btn-round" onClick={p.onShare} aria-label="Share this trip" title="Share this trip">
                <Icon name="share" size={20} />
              </button>
            </div>
            <div data-peek-end />

            <section className="routes" aria-label="Routes">
              <h3>{advice ? `Routes if you leave at ${clock(plan.request.departure, false)}` : 'Routes'}</h3>
              {plan.ranking.map((i) => (
                <RouteRow
                  key={plan.routes[i].id}
                  route={plan.routes[i]}
                  tag={i === plan.recommendation.route ? (advice ? 'Safest now' : 'Best') : null}
                  selected={i === p.selected}
                  onSelect={() => p.onSelect(i)}
                />
              ))}
            </section>

            <RouteDetails route={chosen} />
          </>
        )}
      </Sheet>

      <main className="stage">
        <TripMap
          plan={plan}
          selected={p.selected}
          onSelect={p.onSelect}
          frame={frame}
          heat={heat}
          theme={p.theme}
          padding={
            phone
              ? { top: 150, left: 32, right: 32, bottom: Math.round(window.innerHeight * 0.5) + 16 }
              : { top: 96, left: 56, right: 80, bottom: 56 }
          }
        />
        <div className="map-top">
          {phone && (
            <div className="map-row">
              {plan ? (
                <TripCard plan={plan} onEdit={edit} />
              ) : (
                <button type="button" className="search-card" onClick={() => setSnap('full')}>
                  <Icon name="search" size={20} /> <span>Where to?</span>
                </button>
              )}
              <div className="fab-stack">{themeBtn}</div>
            </div>
          )}
          {(plan || (!phone && !open)) && (
            <div className="map-row">
              {!phone && !open && (
                <button type="button" className="fab" onClick={() => setOpen(true)} aria-label="Show the trip panel">
                  <Icon name="menu" size={22} />
                </button>
              )}
              {plan && <TimeSlider plan={plan} frame={frame} onFrame={setFrame} playing={playing} onPlaying={setPlaying} />}
              {plan && <LayersButton layer={heat} onLayer={setHeat} />}
            </div>
          )}
        </div>
        {!plan && !p.busy && !phone && (
          <div className="stage-empty">
            <p>Enter a trip to see three routes, the weather you will meet on each, and where it turns bad.</p>
          </div>
        )}
        {p.busy && (
          <div className="stage-busy" role="status">
            <span className="spinner" aria-hidden /> Checking the weather on three routes…
          </div>
        )}
      </main>
      <CopilotDock />
    </div>
  )
}

/** The trip as a maps app shows it: start, end, and when. Tap to change it. */
function TripCard({ plan, onEdit }: { plan: Plan; onEdit: () => void }) {
  return (
    <button type="button" className="trip-card" onClick={onEdit} title="Change the trip">
      <span className="trip-stops">
        <span>
          <Icon name="dot" size={16} /> {shortPlace(plan.request.origin.label)}
        </span>
        <span>
          <Icon name="pin" size={16} /> {shortPlace(plan.request.destination.label)}
        </span>
      </span>
      <span className="trip-meta">
        Leave {clock(plan.request.departure)} · {lb(plan.request.load_lb)}
        {plan.scenario === 'demo-storm' && (
          <em className="chip" title="The weather on this trip is made up to show how Headwind handles a storm.">
            Demo storm
          </em>
        )}
      </span>
    </button>
  )
}
