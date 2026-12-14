import type { RouteResult } from '../api/types'
import { clock, duration, miles } from '../lib/format'
import { driverWords, riskName, riskSpans } from '../lib/risk'
import { routeLetter, routeRoads } from '../lib/trip'

const NAMES = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

/** The worst risk the route meets, as a short label: "38 mi Severe" or "Low risk". */
function worstLabel(route: RouteResult): { risk: number; text: string } {
  for (const r of [4, 3, 2, 1]) {
    const mi = Math.round(route.summary.miles_by_risk[r])
    if (mi > 0) return { risk: r, text: `${mi} mi ${NAMES[r]}` }
  }
  return { risk: 0, text: 'Low risk' }
}

export function RiskRail({ route, tall }: { route: RouteResult; tall?: boolean }) {
  const total = route.distance_mi || 1
  return (
    <span className={`rail${tall ? ' is-tall' : ''}`} aria-hidden>
      {riskSpans(route).map((s, i) => (
        <i key={i} className={`rf-${s.risk}`} style={{ flexGrow: s.to - s.from }} />
      ))}
      {route.rests.map((r, i) => (
        <b key={`r${i}`} className="rail-rest" style={{ left: `${(r.mile / total) * 100}%` }} />
      ))}
    </span>
  )
}

interface RowProps {
  route: RouteResult
  tag: string | null
  selected: boolean
  onSelect: () => void
}

/** One route in the list: time first, like a maps app, then roads and risk. */
export function RouteRow({ route, tag, selected, onSelect }: RowProps) {
  const worst = worstLabel(route)
  return (
    <button type="button" className={`route-row${selected ? ' is-selected' : ''}`} aria-pressed={selected} onClick={onSelect}>
      <span className="route-badge" aria-hidden>
        {routeLetter(route)}
      </span>
      <span className="route-main">
        <span className="route-line">
          <b>{duration(route.travel_h)}</b>
          <span className="route-mi">{miles(route.distance_mi)}</span>
          {tag && <em className="route-tag">{tag}</em>}
        </span>
        <span className="route-sub">
          {routeRoads(route)} · arrive {clock(route.arrival)}
        </span>
        <RiskRail route={route} />
      </span>
      <span className={`risk-chip is-${worst.risk}`}>{worst.text}</span>
    </button>
  )
}

/** What the chosen route meets, worst first. */
export function RouteDetails({ route }: { route: RouteResult }) {
  const worst = route.checkpoints[route.summary.worst_checkpoint]
  const rough = [4, 3, 2, 1]
    .map((r) => ({ r, mi: Math.round(route.summary.miles_by_risk[r]) }))
    .filter((x) => x.mi > 0)
  return (
    <section className="details" aria-label={`Weather on Route ${routeLetter(route)}`}>
      <h3>Weather on Route {routeLetter(route)}</h3>
      <RiskRail route={route} tall />
      <ul className="details-mix">
        {rough.length === 0 ? (
          <li>
            <i className="swatch rf-0" /> Low risk the whole way
          </li>
        ) : (
          rough.map(({ r, mi }) => (
            <li key={r}>
              <i className={`swatch rf-${r}`} /> {mi} mi {NAMES[r]}
            </li>
          ))
        )}
      </ul>
      <dl className="details-list">
        <div>
          <dt>Arrive</dt>
          <dd>{clock(route.arrival)}</dd>
        </div>
        <div>
          <dt>Distance</dt>
          <dd>{miles(route.distance_mi)}</dd>
        </div>
        <div>
          <dt>Rest stops</dt>
          <dd>{route.rests.length}</dd>
        </div>
      </dl>
      {worst && worst.risk > 0 && (
        <p className="details-worst">
          Worst at mile {Math.round(worst.mile)}, around {clock(worst.eta)}: {riskName(worst.risk).toLowerCase()},{' '}
          {driverWords(worst).toLowerCase()}.
        </p>
      )}
    </section>
  )
}
