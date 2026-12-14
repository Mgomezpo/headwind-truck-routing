import type { RouteResult } from '../api/types'
import { clock, duration, miles } from '../lib/format'
import { driverWords, riskName, riskSpans } from '../lib/risk'
import { routeLetter, routeRoads } from '../lib/trip'

interface Props {
  route: RouteResult
  recommended: boolean
  selected: boolean
  onSelect: () => void
}

/** A route printed like a weigh ticket: risk miles listed like axle weights. */
export function RouteTicket({ route, recommended, selected, onSelect }: Props) {
  const [low, mod, high, severe, noTravel] = route.summary.miles_by_risk
  const worst = route.checkpoints[route.summary.worst_checkpoint]
  const total = route.distance_mi || 1
  return (
    <button
      type="button"
      className={`ticket${selected ? ' is-selected' : ''}${recommended ? ' is-recommended' : ''}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="ticket-head">
        <span className="ticket-name">
          <b>Route {routeLetter(route)}</b> {routeRoads(route)}
        </span>
        <span className="ticket-time">{duration(route.travel_h)}</span>
      </span>
      {recommended && <span className="ticket-stamp">Recommended</span>}

      <span className="rail" aria-hidden>
        {riskSpans(route).map((s, i) => (
          <i key={i} className={`rf-${s.risk}`} style={{ flexGrow: s.to - s.from }} />
        ))}
        {route.rests.map((r, i) => (
          <b key={`r${i}`} className="rail-rest" style={{ left: `${(r.mile / total) * 100}%` }} />
        ))}
      </span>

      <span className="ticket-rows">
        <Row label="No Travel" value={noTravel} risk={4} />
        <Row label="Severe" value={severe} risk={3} />
        <Row label="High" value={high} risk={2} />
        <Row label="Moderate" value={mod} risk={1} />
        <Row label="Low" value={low} risk={0} />
      </span>

      <span className="ticket-foot">
        <span>
          {miles(route.distance_mi)} · arrive {clock(route.arrival)}
          {route.rests.length > 0 && ` · ${route.rests.length} rest${route.rests.length > 1 ? 's' : ''}`}
        </span>
        {worst && worst.risk > 0 && (
          <span className={`rt-${worst.risk}`}>
            Worst: {riskName(worst.risk)} at mile {Math.round(worst.mile)}, {clock(worst.eta)}. {driverWords(worst)}.
          </span>
        )}
      </span>
    </button>
  )
}

function Row({ label, value, risk }: { label: string; value: number; risk: number }) {
  return (
    <span className={`ticket-row${value > 0 ? '' : ' is-zero'}`}>
      <span>
        <i className={`swatch rf-${risk}`} /> {label} mi
      </span>
      <b>{Math.round(value)}</b>
    </span>
  )
}
