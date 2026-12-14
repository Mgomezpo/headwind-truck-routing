import type { Plan } from '../api/types'
import { clock, duration } from '../lib/format'
import { routeLetter, routeRoads } from '../lib/trip'

/**
 * The one reversed plate on the screen: the answer to "do I roll, and on
 * which road?" in one line, the reason in one more.
 */
export function Verdict({ plan, onLeaveLater }: { plan: Plan; onLeaveLater: (iso: string) => void }) {
  const rec = plan.routes[plan.recommendation.route]
  const advice = plan.departure_advice
  const go = plan.recommendation.go
  const leave = clock(plan.request.departure)

  const [, , high, severe, noTravel] = rec.summary.miles_by_risk
  const rough = severe + noTravel > 0

  let stamp: string
  let title: string
  let body: string
  let tone: 'go' | 'wait' | 'hold'
  let alt: string | null = null
  if (advice && (!go || rough)) {
    // Waiting beats every route that leaves on time: lead with the wait.
    const later = plan.routes[advice.route]
    tone = 'wait'
    stamp = `WAIT ${duration(advice.shift_h).toUpperCase()}`
    title = go ? `Wait, then roll` : "Don't roll yet"
    body = `Leave ${clock(advice.leave_at)} on Route ${routeLetter(later)} (${routeRoads(later)}). ${advice.reason}`
    if (go)
      alt = `Leaving now, Route ${routeLetter(rec)} is the safest, with ${Math.round(severe)} Severe mi.`
  } else if (go) {
    tone = 'go'
    stamp = rough || high > 0 ? 'CAUTION' : 'GO'
    title = `Roll on Route ${routeLetter(rec)}`
    body = `${routeRoads(rec)}. Leave ${leave}, arrive ${clock(rec.arrival)}. ${plan.recommendation.reason}`
  } else {
    tone = 'hold'
    stamp = 'HOLD'
    title = "Don't roll today"
    body = 'Every route crosses No Travel weather at the times you would pass, and waiting up to 24 h does not clear it.'
  }

  return (
    <section className={`verdict is-${tone}`} aria-live="polite">
      <span className="stamp" aria-hidden>
        {stamp}
      </span>
      <h2>{title}</h2>
      <p>{body}</p>
      {alt && <p className="verdict-alt">{alt}</p>}
      {advice && (
        <button type="button" className="verdict-action" onClick={() => onLeaveLater(advice.leave_at)}>
          Plan for {clock(advice.leave_at)}
        </button>
      )}
      {plan.scenario === 'demo-storm' && <p className="sim-flag">Simulated storm. Not real weather.</p>}
    </section>
  )
}
