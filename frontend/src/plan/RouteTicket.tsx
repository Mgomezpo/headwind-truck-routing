import type { RouteResult } from '../api/types'
import { clock, duration, miles } from '../lib/format'
import { driverWords, riskName, riskSpans } from '../lib/risk'
import { routeLetter, routeRoads } from '../lib/trip'

interface Props {
  route: RouteResult
  stamp: string | null
  selected: boolean
  onSelect: () => void
}

const NAMES = ['Low', 'Moderate', 'High', 'Severe', 'No Travel']

/** A route printed like a weigh ticket. The open one shows its details. */
export function RouteTicket({ route, stamp, selected, onSelect }: Props) {
  const worst = route.checkpoints[route.summary.worst_checkpoint]
  const total = route.distance_mi || 1
  // Only the miles that matter, worst first.
  const rough = [4, 3, 2, 1]
    .map((r) => ({ r, mi: Math.round(route.summary.miles_by_risk[r]) }))
    .filter((x) => x.mi > 0)
  return (
    <button
      type="button"
      className={`ticket${selected ? ' is-selected' : ''}${stamp ? ' is-recommended' : ''}`}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <span className="ticket-head">
        <span className="ticket-name">
          <b>Route {routeLetter(route)}</b> {routeRoads(route)}
        </span>
        <span className="ticket-time">{duration(route.travel_h)}</span>
      </span>
      {stamp && <span className="ticket-stamp">{stamp}</span>}

      <span className="rail" aria-hidden>
        {riskSpans(route).map((s, i) => (
          <i key={i} className={`rf-${s.risk}`} style={{ flexGrow: s.to - s.from }} />
        ))}
        {route.rests.map((r, i) => (
          <b key={`r${i}`} className="rail-rest" style={{ left: `${(r.mile / total) * 100}%` }} />
        ))}
      </span>

      <span className="ticket-mix">
        {rough.length === 0
          ? 'Low risk the whole way'
          : rough.map(({ r, mi }) => (
              <span key={r} className={`rt-${r}`}>
                <i className={`swatch rf-${r}`} /> {mi} mi {NAMES[r]}
              </span>
            ))}
      </span>

      {selected && (
        <span className="ticket-foot">
          <span>
            {miles(route.distance_mi)}, arrive {clock(route.arrival)}
            {route.rests.length > 0 && `, ${route.rests.length} rest${route.rests.length > 1 ? 's' : ''}`}
          </span>
          {worst && worst.risk > 0 && (
            <span>
              Worst at mile {Math.round(worst.mile)}, {clock(worst.eta)}: {riskName(worst.risk).toLowerCase()},{' '}
              {driverWords(worst).toLowerCase()}.
            </span>
          )}
        </span>
      )}
    </button>
  )
}
