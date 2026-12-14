import type { Plan } from '../api/types'
import { clock, duration, miles } from '../lib/format'
import { routeLetter } from '../lib/trip'

export type Tone = 'go' | 'caution' | 'wait' | 'hold'

/** The answer in one line, and why in one more. */
export function verdictOf(plan: Plan): { tone: Tone; title: string; body: string } {
  const rec = plan.routes[plan.recommendation.route]
  const advice = plan.departure_advice
  const go = plan.recommendation.go
  const [, , high, severe, noTravel] = rec.summary.miles_by_risk
  const rough = severe + noTravel > 0

  if (advice && (!go || rough)) {
    const later = plan.routes[advice.route]
    return {
      tone: 'wait',
      title: `Wait ${duration(advice.shift_h)}, then roll`,
      body: `Leave at ${clock(advice.leave_at)} on Route ${routeLetter(later)}. ${advice.reason}`,
    }
  }
  if (go) {
    const arrive = `Arrive ${clock(rec.arrival)} · ${miles(rec.distance_mi)}.`
    if (rough || high > 0)
      return { tone: 'caution', title: `Route ${routeLetter(rec)}, with care`, body: `${arrive} ${plan.recommendation.reason}` }
    return { tone: 'go', title: `Route ${routeLetter(rec)} is clear`, body: `${arrive} ${plan.recommendation.reason}` }
  }
  return {
    tone: 'hold',
    title: "Don't roll today",
    body: 'Every route hits No Travel weather when you would pass, and waiting up to 24 h does not clear it.',
  }
}

export function Verdict({ plan }: { plan: Plan }) {
  const v = verdictOf(plan)
  return (
    <section className={`verdict is-${v.tone}`} aria-live="polite">
      <span className="verdict-dot" aria-hidden />
      <div>
        <h2>{v.title}</h2>
        <p>{v.body}</p>
      </div>
    </section>
  )
}
