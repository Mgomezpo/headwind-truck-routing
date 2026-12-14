import { useEffect, useId, useRef, useState } from 'react'
import { searchPlaces } from '../api/client'
import type { Place, PlanInput } from '../api/types'
import { toLocalInput } from '../lib/format'
import { Icon } from '../ui/Icon'

const DENVER: Place = { label: 'Denver, CO', lon: -104.9903, lat: 39.7392 }
const SLC: Place = { label: 'Salt Lake City, UT', lon: -111.891, lat: 40.7608 }
/** Place search that takes longer than this is treated as down, so the field never spins forever. */
const SEARCH_TIMEOUT_MS = 9000

/** A place, no match for what was typed, or the search service did not answer. */
type Found = Place | null | 'error'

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
  const [originText, setOriginText] = useState(initial?.origin.label ?? '')
  const [destination, setDestination] = useState<Place | null>(initial?.destination ?? null)
  const [destText, setDestText] = useState(initial?.destination.label ?? '')
  const [departure, setDeparture] = useState(() =>
    initial ? toLocalInput(new Date(initial.departure)) : toLocalInput(nextQuarterHour()),
  )
  const [load, setLoad] = useState(initial ? String(initial.load_lb) : '42000')
  const [interval, setEvery] = useState<10 | 25 | 50>(initial?.interval_mi ?? 25)
  const [driven, setDriven] = useState(initial ? String(initial.driven_today_h) : '0')
  const [storm, setStorm] = useState(initial?.scenario === 'demo-storm')
  const [more, setMore] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [resolving, setResolving] = useState(false)

  // A shared link or replan replaces the form contents.
  useEffect(() => {
    if (!initial) return
    setOrigin(initial.origin)
    setOriginText(initial.origin.label)
    setDestination(initial.destination)
    setDestText(initial.destination.label)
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
    setOriginText(DENVER.label)
    setDestination(SLC)
    setDestText(SLC.label)
    setDeparture(toLocalInput(dep))
    setLoad('42000')
    setStorm(scenario === 'demo-storm')
    const input = build({ origin: DENVER, destination: SLC, departure: dep.toISOString(), load_lb: 42000, scenario })
    if (input) onSubmit(input)
  }

  /** A place is already picked, or the best match for what was typed. */
  async function resolve(text: string, place: Place | null): Promise<Found> {
    if (place) return place
    const q = text.trim()
    if (q.length < 2) return null
    try {
      const { results } = await searchPlaces(q)
      return results[0] ?? null
    } catch {
      return 'error'
    }
  }

  async function submit() {
    setResolving(true)
    try {
      const [o, d] = await Promise.all([resolve(originText, origin), resolve(destText, destination)])
      if (o === 'error' || d === 'error') {
        setLocalError("Place search isn't answering right now. Try again in a moment, or pick a place from the list.")
        return
      }
      if (!o || !d) {
        const typed = !o ? originText : destText
        setLocalError(
          typed.trim()
            ? `No match for "${typed.trim()}". Try a city and state, like Denver, CO.`
            : 'Pick a start and an end from the list.',
        )
        return
      }
      setOrigin(o)
      setOriginText(o.label)
      setDestination(d)
      setDestText(d.label)
      const input = build({ origin: o, destination: d })
      if (input) onSubmit(input)
    } finally {
      setResolving(false)
    }
  }

  const err = (k: string) => fieldErrors[k]?.[0]

  return (
    <form
      className="trip-form"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      noValidate
    >
      <div className="examples">
        <span>New here? Try</span>
        <button type="button" className="example-chip" disabled={busy} onClick={() => example('live')}>
          Denver → Salt Lake City
        </button>
      </div>
      <div className="fill-lines">
        <div className="pair">
          <PlaceField
            label="From"
            text={originText}
            value={origin}
            onType={(t) => {
              setOriginText(t)
              setOrigin(null)
            }}
            onPick={(p) => {
              setOrigin(p)
              setOriginText(p.label)
            }}
            error={err('origin')}
          />
          <PlaceField
            label="To"
            text={destText}
            value={destination}
            onType={(t) => {
              setDestText(t)
              setDestination(null)
            }}
            onPick={(p) => {
              setDestination(p)
              setDestText(p.label)
            }}
            error={err('destination') ?? err('non_field_errors')}
          />
          <button
            type="button"
            className="swap"
            aria-label="Swap start and end"
            onClick={() => {
              setOrigin(destination)
              setOriginText(destText)
              setDestination(origin)
              setDestText(originText)
            }}
          >
            <Icon name="swap" size={18} />
          </button>
        </div>
        <label className="fill">
          <span className="fill-label">Leave</span>
          <input name="leave" type="datetime-local" value={departure} onChange={(e) => setDeparture(e.target.value)} required />
        </label>
        {err('departure') && <p className="fill-error">{err('departure')}</p>}
        <label className="fill">
          <span className="fill-label">Load</span>
          <span className="fill-unit">
            <input
              name="load"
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
              <input name="driven_today" inputMode="decimal" value={driven} onChange={(e) => setDriven(e.target.value.replace(/[^\d.]/g, ''))} />
              <span>h</span>
            </span>
          </label>
        </div>
      )}

      {localError && (
        <p className="fill-error" role="alert">
          {localError}
        </p>
      )}

      <button className="btn-primary" type="submit" disabled={busy || resolving}>
        {busy ? 'Checking the weather on 3 routes…' : resolving ? 'Finding your places…' : 'Check my routes'}
      </button>
    </form>
  )
}

function PlaceField({
  label,
  text,
  value,
  onType,
  onPick,
  error,
}: {
  label: string
  text: string
  value: Place | null
  onType: (text: string) => void
  onPick: (p: Place) => void
  error?: string
}) {
  const id = useId()
  const [items, setItems] = useState<Place[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [searching, setSearching] = useState(false)
  const [failed, setFailed] = useState(false)
  const ctrl = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!open || text.trim().length < 2 || text === value?.label) {
      setItems([])
      setFailed(false)
      return
    }
    const t = window.setTimeout(async () => {
      ctrl.current?.abort()
      const mine = new AbortController()
      ctrl.current = mine
      const giveUp = window.setTimeout(() => mine.abort(), SEARCH_TIMEOUT_MS)
      setSearching(true)
      try {
        const { results } = await searchPlaces(text.trim(), mine.signal)
        setItems(results)
        setActive(0)
        setFailed(false)
      } catch {
        // A newer search that replaced this one is not a failure.
        if (ctrl.current === mine) {
          setItems([])
          setFailed(true)
        }
      } finally {
        window.clearTimeout(giveUp)
        if (ctrl.current === mine) setSearching(false)
      }
    }, 220)
    return () => window.clearTimeout(t)
  }, [text, open, value])

  function pick(p: Place) {
    onPick(p)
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
        name={`place-${label.toLowerCase()}`}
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
          onType(e.target.value)
          setOpen(true)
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
      {open && failed && !searching && (
        <p className="fill-hint">Place search is slow right now. Keep typing, or press Check and we'll try again.</p>
      )}
      {error && <p className="fill-error">{error}</p>}
    </div>
  )
}
