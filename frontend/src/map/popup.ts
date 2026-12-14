import type { Checkpoint } from '../api/types'
import { clock } from '../lib/format'
import { driverWords, riskName } from '../lib/risk'

/** A checkpoint printed as a small ticket stub. Built with DOM APIs: no HTML strings. */
export function checkpointPopup(cp: Checkpoint): HTMLElement {
  const root = document.createElement('div')
  root.className = 'stub'
  const head = document.createElement('div')
  head.className = 'stub-head'
  const mile = document.createElement('span')
  mile.textContent = `MILE ${Math.round(cp.mile)}`
  const risk = document.createElement('span')
  risk.className = `stub-risk rt-${cp.risk}`
  const sw = document.createElement('i')
  sw.className = `swatch rf-${cp.risk}`
  risk.append(sw, riskName(cp.risk).toUpperCase())
  head.append(mile, risk)

  const rows: [string, string][] = [
    ['ETA', clock(cp.eta)],
    ['Wind', `${Math.round(cp.weather.wind_mph)} mph · gusts ${Math.round(cp.weather.gust_mph)}`],
    ['Rain', `${cp.weather.rain_in_hr.toFixed(2)} in/hr`],
    ['Snow', `${cp.weather.snow_in_hr.toFixed(1)} in/hr`],
  ]
  const dl = document.createElement('dl')
  for (const [k, v] of rows) {
    const dt = document.createElement('dt')
    dt.textContent = k
    const dd = document.createElement('dd')
    dd.textContent = v
    dl.append(dt, dd)
  }
  const why = document.createElement('p')
  why.className = 'stub-why'
  why.textContent = cp.risk === 0 ? 'Clear at the time you pass.' : `${driverWords(cp)} when you pass.`
  root.append(head, dl, why)
  return root
}
