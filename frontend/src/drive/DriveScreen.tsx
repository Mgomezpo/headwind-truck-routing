import { useEffect, useMemo } from 'react'
import type { DriveStatus, Plan, PlanInput, Risk, RouteResult } from '../api/types'
import { alertVoice, stopSpeaking } from '../lib/cab'
import { clock, duration, miles } from '../lib/format'
import { pointAt, type LonLat } from '../lib/geo'
import { riskName, riskSpans } from '../lib/risk'
import { frameAt, routeLetter, routeRoads } from '../lib/trip'
import { TripMap, type Theme } from '../map/TripMap'
import { Icon } from '../ui/Icon'
import { SIM_SPEEDS, useDrive, type Source } from './useDrive'

interface Props {
  plan: Plan
  routeIndex: number
  source: Source
  themePref: 'auto' | Theme
  onThemePref: (t: 'auto' | Theme) => void
  onExit: () => void
  onReplan: (input: PlanInput) => void
}

export function DriveScreen({ plan, routeIndex, source, themePref, onThemePref, onExit, onReplan }: Props) {
  const route = plan.routes[routeIndex]
  const d = useDrive({ plan, route, source })
  const hour = d.now.getHours()
  const theme: Theme = themePref === 'auto' ? (hour >= 18 || hour < 6 ? 'night' : 'day') : themePref

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => () => stopSpeaking(), [])

  const s = d.status
  const levels = useMemo(() => liveLevels(route, s), [route, s])
  const hosLeft = Math.max(0, 11 - d.hours.today)
  const breakIn = Math.max(0, 8 - d.hours.sinceBreak)

  function replanHere() {
    const at = pointAt(route.geometry as LonLat[], d.cum, d.mile).point
    onReplan({
      origin: { label: `Mile ${Math.round(d.mile)} on Route ${routeLetter(route)}`, lon: at[0], lat: at[1] },
      destination: plan.request.destination,
      departure: d.now.toISOString(),
      load_lb: plan.request.load_lb,
      interval_mi: plan.request.interval_mi as 10 | 25 | 50,
      driven_today_h: Math.min(11, Math.round(d.hours.today * 10) / 10),
      include_rests: true,
      scenario: plan.scenario,
    })
  }

  return (
    <div className="drive" data-source={source}>
      <header className="drive-bar">
        <button type="button" className="icon-btn" onClick={onExit} aria-label="End drive and go back to the plan">
          <Icon name="back" />
        </button>
        <div className="drive-route">
          <b>Route {routeLetter(route)}</b>
          <span>{routeRoads(route)}</span>
        </div>
        <time className="drive-clock" dateTime={d.now.toISOString()}>
          {clock(d.now, false)}
          {source === 'simulated' && <small>SIM</small>}
        </time>
        <button
          type="button"
          className="icon-btn"
          aria-pressed={d.muted}
          aria-label={d.muted ? 'Turn voice alerts on' : 'Mute voice alerts'}
          onClick={() => {
            if (!d.muted) stopSpeaking()
            d.setMuted(!d.muted)
          }}
        >
          <Icon name={d.muted ? 'mute' : 'sound'} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Theme: ${themePref}. Change`}
          onClick={() => onThemePref(themePref === 'auto' ? (theme === 'day' ? 'night' : 'day') : 'auto')}
        >
          <Icon name={theme === 'day' ? 'sun' : 'moon'} />
          {themePref === 'auto' && <small className="auto-tag">A</small>}
        </button>
      </header>

      {plan.scenario === 'demo-storm' && <p className="sim-flag is-bar">Simulated storm. Not real weather.</p>}

      <div className="drive-body">
        <section className="drive-panel">
          <NowStrip status={s} mile={d.mile} route={route} />

          {d.arrived ? (
            <section className="plate is-go">
              <h2>You made it</h2>
              <p>
                {plan.request.destination.label}, {clock(d.now)}.
              </p>
            </section>
          ) : (
            <>
              <NextCard status={s} />
              <DoPlate status={s} mile={d.mile} resting={d.restingUntil} canRest onRest={d.takeRest} />
            </>
          )}

          <MileRail route={route} levels={levels} mile={d.mile} status={s} />

          <dl className="hos">
            <div>
              <dt>Drive left today</dt>
              <dd>{duration(hosLeft)}</dd>
            </div>
            <div>
              <dt>Break due in</dt>
              <dd>{breakIn <= 0 ? 'Now' : duration(breakIn)}</dd>
            </div>
            <div>
              <dt>Miles left</dt>
              <dd>{miles(s?.miles_left ?? route.distance_mi - d.mile)}</dd>
            </div>
          </dl>

          {d.offRoute && (
            <p className="callout is-warn" role="status">
              You are more than a mile off the planned route.
            </p>
          )}
          {!d.muted && noEnglishVoice() && (
            <p className="callout" role="status">
              This device has no English voice, so alerts chime and show on screen without speech.
            </p>
          )}
          {d.gpsError && (
            <p className="callout" role="status">
              {d.gpsError}
            </p>
          )}

          <div className="drive-actions">
            {source === 'simulated' && (
              <div className="sim-controls" role="group" aria-label="Simulation">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={d.paused ? 'Resume simulation' : 'Pause simulation'}
                  onClick={() => d.setPaused(!d.paused)}
                >
                  <Icon name={d.paused ? 'play' : 'pause'} />
                </button>
                <div className="seg is-small" role="radiogroup" aria-label="Simulation speed">
                  {SIM_SPEEDS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={d.speed === v}
                      className={d.speed === v ? 'is-on' : ''}
                      onClick={() => d.setSpeed(v)}
                    >
                      {v}×
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button type="button" className="btn-secondary" onClick={replanHere}>
              <Icon name="replan" size={20} /> Replan from here
            </button>
          </div>
        </section>

        <section className="drive-map">
          <TripMap
            plan={plan}
            selected={routeIndex}
            frame={frameAt(plan, d.now)}
            heat="risk"
            theme={theme}
            liveMile={d.mile}
            follow
          />
        </section>
      </div>

      {d.banner && (
        <div className={`alert-banner is-${d.banner.level}`} role="alert">
          <div>
            <b>{d.banner.title}</b>
            <p>{d.banner.detail}</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Dismiss alert" onClick={d.dismissBanner}>
            <Icon name="close" />
          </button>
        </div>
      )}
    </div>
  )
}

function NowStrip({ status, mile, route }: { status: DriveStatus | null; mile: number; route: RouteResult }) {
  const r = (status?.risk_now ?? 0) as Risk
  return (
    <div className="now-strip">
      <span className={`now-risk rt-${r}`}>
        <i className={`swatch is-big rf-${r}`} />
        <span>
          <small>Here now</small>
          <b>{riskName(r)}</b>
        </span>
      </span>
      <span className="now-mile">
        <small>Mile</small>
        <b>
          {Math.round(mile)}
          <span> / {Math.round(route.distance_mi)}</span>
        </b>
      </span>
    </div>
  )
}

function NextCard({ status }: { status: DriveStatus | null }) {
  const h = status?.hazard
  if (!status) return <section className="next is-loading">Reading the road ahead…</section>
  if (!h)
    return (
      <section className="next is-clear">
        <small>Next 3 hours</small>
        <h2>Clear road</h2>
        <p>No High, Severe or No Travel weather on your route in the next 3 hours.</p>
      </section>
    )
  return (
    <section className={`next is-risk-${h.risk}`}>
      <small>Coming up</small>
      <h2>
        <span className={`rt-${h.risk}`}>{h.what}</span> in {Math.round(h.miles_away)} mi
      </h2>
      <p>
        About {duration(h.minutes_away / 60)}, at {clock(h.eta, false)}. Miles {Math.round(h.start_mile)} to{' '}
        {Math.round(h.end_mile)}.
      </p>
    </section>
  )
}

function DoPlate({
  status,
  mile,
  resting,
  canRest,
  onRest,
}: {
  status: DriveStatus | null
  mile: number
  resting: Date | null
  canRest: boolean
  onRest: (h: number) => void
}) {
  if (resting)
    return (
      <section className="plate is-rest">
        <small>Parked</small>
        <h2>Resting until {clock(resting, false)}</h2>
        <p>The clock keeps running in the simulation. Headwind wakes you if the road ahead changes.</p>
      </section>
    )
  const a = status?.action
  if (!a) return null
  const title =
    a.kind === 'stop'
      ? a.stop
        ? `Stop at ${a.stop.name}`
        : 'Find a safe place to stop'
      : a.kind === 'rest'
        ? (a.wait_h ?? 0) >= 10
          ? 'Take your 10-hour reset'
          : 'Take your 30-minute break'
        : a.kind === 'caution'
          ? 'Slow down ahead'
          : 'Keep rolling'
  return (
    <section className={`plate is-${a.kind}`}>
      <small>Do this</small>
      <h2>{title}</h2>
      <p>{a.text}</p>
      {canRest && a.wait_h && (a.kind === 'rest' || (a.kind === 'stop' && a.stop && a.stop.mile - mile <= 3)) ? (
        <button type="button" className="btn-plate" onClick={() => onRest(a.wait_h!)}>
          <Icon name="bed" size={20} /> I'm parked · wait {duration(a.wait_h)}
        </button>
      ) : null}
    </section>
  )
}

function MileRail({
  route,
  levels,
  mile,
  status,
}: {
  route: RouteResult
  levels: Risk[]
  mile: number
  status: DriveStatus | null
}) {
  const total = route.distance_mi || 1
  const pct = (m: number) => `${Math.max(0, Math.min(100, (m / total) * 100))}%`
  const stop = status?.action.stop
  return (
    <figure className="mile-rail" aria-label={`Route risk by mile. You are at mile ${Math.round(mile)}.`}>
      <div className="rail is-tall">
        {riskSpans(route, levels).map((sp, i) => (
          <i key={i} className={`rf-${sp.risk}`} style={{ flexGrow: sp.to - sp.from }} />
        ))}
        <span className="rail-done" style={{ width: pct(mile) }} />
        {route.checkpoints.map((c, i) => (
          <b key={i} className="rail-detent" style={{ left: pct(c.mile) }} />
        ))}
        {stop && <span className="rail-stop" style={{ left: pct(stop.mile) }} title={stop.name} />}
        <span className="rail-truck" style={{ left: pct(mile) }} />
      </div>
      <figcaption>
        <span>{route.checkpoints[0] ? 'Start' : ''}</span>
        <span>{Math.round(total)} mi</span>
      </figcaption>
    </figure>
  )
}

function noEnglishVoice(): boolean {
  return 'speechSynthesis' in window && window.speechSynthesis.getVoices().length > 0 && !alertVoice()
}

/** Planned risk behind the truck, re-timed risk ahead of it. */
function liveLevels(route: RouteResult, s: DriveStatus | null): Risk[] {
  const ahead = new Map((s?.ahead ?? []).map((a) => [a.mile, a.risk]))
  return route.checkpoints.map((c) => (ahead.get(c.mile) ?? c.risk) as Risk)
}
