import { useEffect, useMemo, useState } from 'react'
import type { DriveStatus, Plan, PlanInput, Risk, RouteResult } from '../api/types'
import { CopilotDock } from '../copilot/CopilotDock'
import { tripFacts } from '../copilot/facts'
import { alertVoice, stopSpeaking } from '../lib/cab'
import { clock, duration, miles } from '../lib/format'
import { pointAt, type LonLat } from '../lib/geo'
import { riskName, riskSpans } from '../lib/risk'
import { frameAt, routeLetter, routeRoads } from '../lib/trip'
import { TripMap, type Theme } from '../map/TripMap'
import { Icon } from '../ui/Icon'
import { Sheet, usePhone, type Snap } from '../ui/Sheet'
import { SIM_SPEEDS, useDrive, type Source } from './useDrive'

interface Props {
  plan: Plan
  routeIndex: number
  source: Source
  themePref: 'auto' | Theme
  onThemePref: (t: 'auto' | Theme) => void
  onExit: () => void
  onReplan: (input: PlanInput) => void
  onSource: (s: Source) => void
}

export function DriveScreen({ plan, routeIndex, source, themePref, onThemePref, onExit, onReplan, onSource }: Props) {
  const route = plan.routes[routeIndex]
  const phone = usePhone()
  const [snap, setSnap] = useState<Snap>('peek')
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
  const storm = plan.scenario === 'demo-storm'

  // No location (blocked, or no GPS at all): play the trip rather than sit at mile 0.
  useEffect(() => {
    if (source === 'gps' && d.gpsError) onSource('simulated')
  }, [source, d.gpsError, onSource])

  // What the co-driver may say about the trip, kept current as the truck moves.
  useEffect(() => {
    const h = s?.hazard
    tripFacts.current = {
      origin: plan.request.origin.label,
      destination: plan.request.destination.label,
      route: `Route ${routeLetter(route)}, ${routeRoads(route)}${storm ? ' (a simulated storm for the demo)' : ''}`,
      miles_left: s?.miles_left ?? null,
      risk_now: riskName((s?.risk_now ?? 0) as Risk),
      coming_up: h
        ? `${h.what} in ${Math.round(h.miles_away)} miles, around ${clock(h.eta, false)}.`
        : 'Clear road for the next 3 hours.',
      do_this: s?.action.text ?? '',
      drive_left: duration(hosLeft),
    }
  }, [s, plan, route, storm, hosLeft])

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

  const left = s?.miles_left ?? route.distance_mi - d.mile
  return (
    <div className="drive" data-source={source}>
      <Sheet snap={snap} onSnap={setSnap} label="Trip" className="drive-sheet">
        <div className="strip">
          <div className="strip-main">
            <b>{d.arrived ? 'Arrived' : `${miles(left)} left`}</b>
            <span>
              Route {routeLetter(route)} · {clock(d.now, false)}
              {(source === 'simulated' || storm) && (
                <em className="chip" title={storm ? 'Demo storm: the weather on this trip is made up for the demo' : 'Preview: Headwind is playing the trip'}>
                  {storm ? 'Demo storm' : 'Preview'}
                </em>
              )}
            </span>
          </div>
          <button type="button" className="btn-exit" onClick={onExit}>
            Exit
          </button>
        </div>

        <div className="mode-row">
          {source === 'simulated' ? (
            <>
              <button
                type="button"
                className="btn-round"
                aria-label={d.paused ? 'Play the trip' : 'Pause the trip'}
                onClick={() => d.setPaused(!d.paused)}
              >
                <Icon name={d.paused ? 'play' : 'pause'} size={20} />
              </button>
              <div className="seg" role="radiogroup" aria-label="Playback speed">
                {SIM_SPEEDS.map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={d.speed === v} className={d.speed === v ? 'is-on' : ''} onClick={() => d.setSpeed(v)}>
                    {v}×
                  </button>
                ))}
              </div>
            </>
          ) : (
            <span className="mode-text">Following your GPS</span>
          )}
          <button type="button" className="link" onClick={() => onSource(source === 'simulated' ? 'gps' : 'simulated')}>
            {source === 'simulated' ? 'Use my GPS' : 'Play the trip'}
          </button>
        </div>
        <div data-peek-end />

        <NowStrip status={s} mile={d.mile} route={route} />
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
            <dt>To go</dt>
            <dd>{miles(left)}</dd>
          </div>
        </dl>

        {d.offRoute && (
          <p className="callout is-warn" role="status">
            You are more than a mile off the planned route.
          </p>
        )}
        {d.gpsError && (
          <p className="callout" role="status">
            {d.gpsError}
          </p>
        )}
        <p className="drive-note">
          {source === 'simulated'
            ? 'No GPS here, so Headwind plays the trip for you, fast. Alerts, stops and rests work as they would on the road.'
            : 'Headwind follows your GPS and checks the road ahead as you drive.'}
        </p>
        <button type="button" className="btn-secondary" onClick={replanHere}>
          <Icon name="replan" size={20} /> Replan from here
        </button>
      </Sheet>

      <main className="stage">
        <TripMap
          plan={plan}
          selected={routeIndex}
          frame={frameAt(plan, d.now)}
          heat="risk"
          theme={theme}
          liveMile={d.mile}
          follow
          padding={phone ? { top: 200, bottom: 200, left: 24, right: 24 } : { top: 180, bottom: 40, left: 40, right: 40 }}
        />
        <div className="map-top">
          {d.banner && (
            <div className={`alert-card is-${d.banner.level}`} role="alert">
              <Icon name="warn" size={22} />
              <div>
                <b>{d.banner.title}</b>
                <p>{d.banner.detail}</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Dismiss alert" onClick={d.dismissBanner}>
                <Icon name="close" size={18} />
              </button>
            </div>
          )}
          {d.arrived ? (
            <section className="sign is-go">
              <h2>You made it</h2>
              <p>
                {plan.request.destination.label}, {clock(d.now)}.
              </p>
            </section>
          ) : (
            <DoPlate status={s} mile={d.mile} resting={d.restingUntil} canRest onRest={d.takeRest} />
          )}
        </div>
        <div className="map-fabs">
          <button
            type="button"
            className="fab"
            aria-pressed={d.muted}
            title={noEnglishVoice() ? 'This device has no English voice: alerts chime and show on screen.' : undefined}
            aria-label={d.muted ? 'Turn voice alerts on' : 'Mute voice alerts'}
            onClick={() => {
              if (!d.muted) stopSpeaking()
              d.setMuted(!d.muted)
            }}
          >
            <Icon name={d.muted ? 'mute' : 'sound'} size={22} />
          </button>
          <button
            type="button"
            className="fab"
            aria-label={`Theme: ${themePref}. Change`}
            onClick={() => onThemePref(themePref === 'auto' ? (theme === 'day' ? 'night' : 'day') : 'auto')}
          >
            <Icon name={theme === 'day' ? 'sun' : 'moon'} size={22} />
          </button>
        </div>
      </main>
      <CopilotDock />
    </div>
  )
}

function NowStrip({ status, mile, route }: { status: DriveStatus | null; mile: number; route: RouteResult }) {
  const r = (status?.risk_now ?? 0) as Risk
  return (
    <div className="now-strip">
      <span className={`now-risk rt-${r}`}>
        <i className={`swatch is-big rf-${r}`} />
        <b>{riskName(r)} here</b>
      </span>
      <b className="now-mile">
        Mile {Math.round(mile)}
        <span> of {Math.round(route.distance_mi)}</span>
      </b>
    </div>
  )
}

/** The hazard ahead in one line, under the action it calls for. */
function HazardLine({ status }: { status: DriveStatus }) {
  const h = status.hazard
  if (!h) return <p className="sign-line">Clear road for the next 3 hours.</p>
  return (
    <p className="sign-line">
      <span className={`sign-risk is-${h.risk}`}>{h.what}</span> in {Math.round(h.miles_away)} mi, at{' '}
      {clock(h.eta, false)}.
    </p>
  )
}

/** The server's advice minus whatever the headline already says. */
function detail(text: string, title: string): string {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim()
  return text
    .split(/(?<=\.)\s+/)
    .map((sentence) => {
      if (norm(sentence) === norm(title)) return ''
      if (norm(sentence).startsWith(norm(title))) {
        const rest = sentence.slice(title.length).replace(/^[,\s]+/, '')
        return rest.charAt(0).toUpperCase() + rest.slice(1)
      }
      return sentence
    })
    .filter(Boolean)
    .join(' ')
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
      <section className="sign is-rest">
        <h2>Resting until {clock(resting, false)}</h2>
        <p>Headwind will tell you if the road ahead changes.</p>
      </section>
    )
  const a = status?.action
  if (!status || !a)
    return (
      <section className="sign is-loading" role="status">
        <p>Reading the road ahead…</p>
      </section>
    )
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
    <section className={`sign is-${a.kind}`}>
      <h2>{title}</h2>
      <HazardLine status={status} />
      {a.kind !== 'continue' && detail(a.text, title) && <p>{detail(a.text, title)}</p>}
      {canRest && a.wait_h && (a.kind === 'rest' || (a.kind === 'stop' && a.stop && a.stop.mile - mile <= 3)) ? (
        <button type="button" className="btn-sign" onClick={() => onRest(a.wait_h!)}>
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
        {stop && <span className="rail-stop" style={{ left: pct(stop.mile) }} title={stop.name} />}
        <span className="rail-truck" style={{ left: pct(mile) }} />
      </div>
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
