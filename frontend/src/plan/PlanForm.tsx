import { useEffect, useId, useRef, useState } from 'react'
import { searchPlaces } from '../api/client'
import type { Place, PlanInput } from '../api/types'
import { toLocalInput } from '../lib/format'
import { Icon } from '../ui/Icon'

const DENVER: Place = { label: 'Denver, CO', lon: -104.9903, lat: 39.7392 }
const SLC: Place = { label: 'Salt Lake City, UT', lon: -111.891, lat: 40.7608 }

function nextQuarterHour(): Date {
  const d = new Date()
  d.setSeconds(0, 0)
  d.setMinutes(Math.ceil((d.getMinutes() + 1) / 15) * 15)
  return d
}

interface Props {
  initial: PlanInput | null
  busy: boolean
  fieldErrors: Record<string, string[]>
  onSubmit: (input: PlanInput) => void
}

export function PlanForm({ initial, busy, fieldErrors, onSubmit }: Props) {
  const [origin, setOrigin] = useState<Place | null>(initial?.origin ?? null)
  const [destination, setDestination] = useState<Place | null>(initial?.destination ?? null)
  const [departure, setDeparture] = useState(() =>
    initial ? toLocalInput(new Date(initial.departure)) : toLocalInput(nextQuarterHour()),
  )
  const [load, setLoad] = useState(initial ? String(initial.load_lb) : '42000')
  const [interval, setEvery] = useState<10 | 25 | 50>(initial?.interval_mi ?? 25)
  const [driven, setDriven] = useState(initial ? String(initial.driven_today_h) : '0')
  const [storm, setStorm] = useState(initial?.scenario === 'demo-storm')
  const [more, setMore] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  // A shared link or replan replaces the form contents.
  useEffect(() => {
    if (!initial) return
    setOrigin(initial.origin)
    setDestination(initial.destination)
    setDeparture(toLocalInput(new Date(initial.departure)))
    setLoad(String(initial.load_lb))
    setEvery(initial.interval_mi)
    setDriven(String(initial.driven_today_h))
    setStorm(initial.scenario === 'demo-storm')
  }, [initial])

  function build(over: Partial<PlanInput> = {}): PlanInput | null {
    const o = over.origin ?? origin
    const d = over.destination ?? destination
    if (!o || !d) {
      setLocalError('Pick a start and an end from the list.')
      return null
    }
    const lb = Number(String(over.load_lb ?? load).replace(/[,\s]/g, ''))
    if (!Number.isFinite(lb) || lb < 0 || lb > 80000) {
      setLocalError('Load must be between 0 and 80,000 lb.')
      return null
    }
    const dep = over.departure ? new Date(over.departure) : new Date(departure)
    if (Number.isNaN(dep.getTime())) {
      setLocalError('Pick a departure date and time.')
      return null
    }
    setLocalError(null)
    return {
      origin: o,
      destination: d,
      departure: dep.toISOString(),
      load_lb: lb,
      interval_mi: over.interval_mi ?? interval,
      driven_today_h: Math.max(0, Math.min(11, Number(driven) || 0)),
      include_rests: true,
      scenario: over.scenario ?? (storm ? 'demo-storm' : 'live'),
    }
  }

  function example(scenario: 'live' | 'demo-storm') {
    const dep = nextQuarterHour()
    setOrigin(DENVER)
    setDestination(SLC)
    setDeparture(toLocalInput(dep))
    setLoad('42000')
    setStorm(scenario === 'demo-storm')
    const input = build({ origin: DENVER, destination: SLC, departure: dep.toISOString(), load_lb: 42000, scenario })
    if (input) onSubmit(input)
  }

  const err = (k: string) => fieldErrors[k]?.[0]

  return (
    <form
      className="trip-form"
      onSubmit={(e) => {
        e.preventDefault()
        const input = build()
        if (input) onSubmit(input)
      }}
      noValidate
    >
      <div className="fill-lines">
        <div className="pair">
          <PlaceField label="From" value={origin} onChange={setOrigin} error={err('origin')} />
          <PlaceField label="To" value={destination} onChange={setDestination} error={err('destination') ?? err('non_field_errors')} />
          <button
            type="button"
            className="swap"
            aria-label="Swap start and end"
            onClick={() => {
              setOrigin(destination)
              setDestination(origin)
            }}
          >
            <Icon name="swap" size={18} />
          </button>
        </div>
        <label className="fill">
          <span className="fill-label">Leave</span>
          <input type="datetime-local" value={departure} onChange={(e) => setDeparture(e.target.value)} required />
        </label>
        {err('departure') && <p className="fill-error">{err('departure')}</p>}
        <label className="fill">
          <span className="fill-label">Load</span>
          <span className="fill-unit">
            <input
              inputMode="numeric"
              value={Number(load.replace(/[,\s]/g, '')) ? Number(load.replace(/[,\s]/g, '')).toLocaleString('en-US') : load}
              onChange={(e) => setLoad(e.target.value.replace(/[^\d]/g, ''))}
              aria-describedby="load-hint"
            />
            <span>lb</span>
          </span>
        </label>
        <p id="load-hint" className="fill-hint">
          Cargo only. Over 30,000 lb, 45 mph wind is No Travel; over 40,000 lb, 35 mph is Severe.
        </p>
        {err('load_lb') && <p className="fill-error">{err('load_lb')}</p>}
      </div>

      <button type="button" className="more-toggle" aria-expanded={more} onClick={() => setMore((v) => !v)}>
        {more ? 'Fewer options' : 'More options'}
      </button>
      {more && (
        <div className="more">
          <fieldset className="seg">
            <legend>Check weather every</legend>
            {([10, 25, 50] as const).map((v) => (
              <label key={v} className={interval === v ? 'is-on' : ''}>
                <input type="radio" name="interval" checked={interval === v} onChange={() => setEvery(v)} />
                {v} mi
              </label>
            ))}
          </fieldset>
          <label className="fill">
            <span className="fill-label">Driven today</span>
            <span className="fill-unit">
              <input inputMode="decimal" value={driven} onChange={(e) => setDriven(e.target.value.replace(/[^\d.]/g, ''))} />
              <span>h</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" checked={storm} onChange={(e) => setStorm(e.target.checked)} />
            <span>
              <b>Simulated storm.</b> Puts a fake winter storm on the corridor to show how Headwind reacts.
            </span>
          </label>
        </div>
      )}

      {localError && (
        <p className="fill-error" role="alert">
          {localError}
        </p>
      )}

      <button className="btn-primary" type="submit" disabled={busy}>
        {busy ? 'Checking the weather on 3 routes…' : 'Check my routes'}
      </button>
      <div className="examples">
        <span>Try:</span>
        <button type="button" className="link" disabled={busy} onClick={() => example('live')}>
          Denver → Salt Lake City
        </button>
        <button type="button" className="link" disabled={busy} onClick={() => example('demo-storm')}>
          Same trip, simulated storm
        </button>
      </div>
    </form>
  )
}

function PlaceField({
  label,
  value,
  onChange,
  error,
}: {
  label: string
  value: Place | null
  onChange: (p: Place | null) => void
  error?: string
}) {
  const id = useId()
  const [text, setText] = useState(value?.label ?? '')
  const [items, setItems] = useState<Place[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [searching, setSearching] = useState(false)
  const ctrl = useRef<AbortController | null>(null)

  useEffect(() => setText(value?.label ?? ''), [value])

  useEffect(() => {
    if (!open || text.trim().length < 2 || text === value?.label) {
      setItems([])
      return
    }
    const t = window.setTimeout(async () => {
      ctrl.current?.abort()
      ctrl.current = new AbortController()
      setSearching(true)
      try {
        const { results } = await searchPlaces(text.trim(), ctrl.current.signal)
        setItems(results)
        setActive(0)
      } catch {
        setItems([])
      } finally {
        setSearching(false)
      }
    }, 220)
    return () => window.clearTimeout(t)
  }, [text, open, value])

  function pick(p: Place) {
    onChange(p)
    setText(p.label)
    setOpen(false)
    setItems([])
  }

  const listId = `${id}-list`
  return (
    <div className="fill place">
      <label className="fill-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
        aria-invalid={!!error}
        autoComplete="off"
        placeholder="City, state"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setOpen(true)
          if (value) onChange(null)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!items.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => (a + 1) % items.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => (a - 1 + items.length) % items.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(items[active])
          } else if (e.key === 'Escape') setOpen(false)
        }}
      />
      {searching && <span className="fill-spin" aria-hidden />}
      {open && items.length > 0 && (
        <ul id={listId} role="listbox" className="suggest">
          {items.map((p, i) => (
            <li
              key={`${p.label}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(p)
              }}
            >
              {p.label}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="fill-error">{error}</p>}
    </div>
  )
}
