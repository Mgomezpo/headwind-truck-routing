import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, fetchPlan } from './api/client'
import type { Plan, PlanInput } from './api/types'
import { DriveScreen } from './drive/DriveScreen'
import type { Source } from './drive/useDrive'
import { loadPlan, savePlan, tripFromQuery, tripToQuery } from './lib/share'
import type { Theme } from './map/TripMap'
import { PlanScreen } from './plan/PlanScreen'

type ThemePref = 'auto' | Theme

function autoTheme(): Theme {
  const h = new Date().getHours()
  return h >= 18 || h < 6 ? 'night' : 'day'
}

export default function App() {
  const [input, setInput] = useState<PlanInput | null>(() => tripFromQuery(window.location.search))
  const [plan, setPlan] = useState<Plan | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const [selected, setSelected] = useState(0)
  const [drive, setDrive] = useState<Source | null>(null)
  const [themePref, setThemePref] = useState<ThemePref>('auto')
  const [toast, setToast] = useState<string | null>(null)
  const ctrl = useRef<AbortController | null>(null)

  const theme: Theme = themePref === 'auto' ? autoTheme() : themePref

  useEffect(() => {
    if (!drive) document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'day' ? '#f4f1e8' : '#121416')
  }, [theme, drive])

  const submit = useCallback(async (next: PlanInput) => {
    ctrl.current?.abort()
    ctrl.current = new AbortController()
    setInput(next)
    setBusy(true)
    setError(null)
    setFieldErrors({})
    window.history.replaceState(null, '', `?${tripToQuery(next)}`)
    try {
      const p = await fetchPlan(next, ctrl.current.signal)
      setPlan(p)
      setSavedAt(null)
      setSelected(p.recommendation.route)
      savePlan(p)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      if (e instanceof ApiError) {
        setError(e.message)
        setFieldErrors(e.fields)
      } else setError('Something went wrong. Try again.')
      // No signal: fall back to the last plan we saved.
      if (!navigator.onLine) {
        const saved = loadPlan()
        if (saved) {
          setPlan(saved.plan)
          setSavedAt(saved.savedAt)
          setSelected(saved.plan.recommendation.route)
        }
      }
    } finally {
      setBusy(false)
    }
  }, [])

  // A shared link plans itself on open; otherwise show the saved plan if offline.
  useEffect(() => {
    if (input) {
      void submit(input)
      return
    }
    if (!navigator.onLine) {
      const saved = loadPlan()
      if (saved) {
        setPlan(saved.plan)
        setSavedAt(saved.savedAt)
        setSelected(saved.plan.recommendation.route)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 2600)
    return () => window.clearTimeout(t)
  }, [toast])

  async function share() {
    const url = window.location.href
    const title = plan ? `${plan.request.origin.label} to ${plan.request.destination.label}` : 'Headwind trip'
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title, url })
        return
      }
      await navigator.clipboard.writeText(url)
      setToast('Trip link copied. Anyone who opens it sees this plan.')
    } catch {
      setToast(url)
    }
  }

  if (drive && plan) {
    return (
      <DriveScreen
        key={`${plan.window.start}-${selected}-${drive}`}
        plan={plan}
        routeIndex={selected}
        source={drive}
        themePref={themePref}
        onThemePref={setThemePref}
        onExit={() => setDrive(null)}
        onSource={setDrive}
        onReplan={(next) => {
          setDrive(null)
          void submit(next)
        }}
      />
    )
  }

  return (
    <>
      <PlanScreen
        input={input}
        plan={plan}
        savedAt={savedAt}
        busy={busy}
        error={error}
        fieldErrors={fieldErrors}
        selected={selected}
        onSelect={setSelected}
        onSubmit={submit}
        onDrive={setDrive}
        onShare={share}
        theme={theme}
        onToggleTheme={() => setThemePref(theme === 'day' ? 'night' : 'day')}
      />
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  )
}
