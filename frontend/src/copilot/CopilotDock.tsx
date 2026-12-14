import { useEffect, useRef, useState } from 'react'
import { fetchHealth } from '../api/client'
import { Icon } from '../ui/Icon'
import { tripFacts } from './facts'
import type { Caption, Mood } from './realtime'
import { useCopilot, type Copilot, type CopilotPhase } from './useCopilot'

const DOTS = 13
// Taller in the middle, like a voice memo.
const SHAPE = Array.from({ length: DOTS }, (_, i) => 0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / DOTS))

/** Things a driver can say to her without typing, one tap each. */
const SUGGESTIONS = ["What's coming up on the road?", 'Where should I stop?', 'How much farther to go?', 'Tell me something about you.']

/** Asked once per page load: is the co-driver switched on on this server? */
let availability: Promise<boolean> | null = null
function copilotAvailable(): Promise<boolean> {
  availability ??= fetchHealth()
    .then((h) => h.copilot === true)
    .catch(() => false)
  return availability
}

/** The co-driver button only shows when the server can open a call. */
function useCopilotAvailable(): boolean {
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let alive = true
    void copilotAvailable().then((ok) => alive && setAvailable(ok))
    return () => {
      alive = false
    }
  }, [])
  return available
}

type View = Pick<Copilot, 'phase' | 'mood' | 'error' | 'level' | 'captions' | 'muted' | 'start' | 'stop' | 'ask' | 'toggleMute'>

/**
 * Dev only: `?voice=live|connecting|error` (with `&min=1`, `&mood=`, `&muted=1`)
 * shows the call's screens without a microphone or an OpenAI key, to check the design.
 */
function previewView(): { view: View; min: boolean } | null {
  if (!import.meta.env.DEV) return null
  const p = new URLSearchParams(window.location.search)
  const phase = p.get('voice') as CopilotPhase | null
  if (!phase || !['connecting', 'live', 'error'].includes(phase)) return null
  const noop = () => {}
  const level = { current: 0.55 }
  const captions: Caption[] = [
    { id: 1, who: 'you', text: 'Where should I stop?', open: false },
    { id: 2, who: 'her', text: 'Rifle Rest Area, in about forty miles. Good spot for a break.', open: false },
  ]
  return {
    min: p.get('min') === '1',
    view: {
      phase,
      mood: (p.get('mood') as Mood) || 'speaking',
      error: phase === 'error' ? 'The co-driver could not connect. Try again in a minute.' : null,
      level,
      captions,
      muted: p.get('muted') === '1',
      start: noop,
      stop: noop,
      ask: noop,
      toggleMute: noop,
    },
  }
}

const STATUS: Record<CopilotPhase, Record<Mood, string> | string> = {
  off: '',
  connecting: 'Calling…',
  error: 'Call ended',
  live: { listening: 'Listening', thinking: 'Thinking…', speaking: 'Talking' },
}

function statusText(phase: CopilotPhase, mood: Mood): string {
  const s = STATUS[phase]
  return typeof s === 'string' ? s : s[mood]
}

/**
 * The co-driver. Off, it is a round mic button. Tapped, it opens a call
 * panel: her state, live captions, one-tap questions, mute and hang up.
 * Minimized, the call folds into a pill that keeps listening.
 */
export function CopilotDock() {
  const live = useCopilot(() => tripFacts.current)
  const preview = previewView()
  const c: View = preview ? preview.view : live
  const available = useCopilotAvailable() || preview !== null
  const [minimized, setMinimized] = useState(preview?.min ?? false)
  const dots = useRef<HTMLSpanElement[]>([])
  const { phase, mood } = c

  useEffect(() => {
    if (phase !== 'live' && phase !== 'connecting') return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    const draw = (t: number) => {
      const idle = 0.12 + 0.05 * Math.sin(t / 420)
      const level =
        phase === 'connecting'
          ? 0.25 + 0.2 * Math.sin(t / 260)
          : mood === 'thinking'
            ? 0.16 + 0.08 * Math.sin(t / 300)
            : Math.max(idle, c.level.current)
      dots.current.forEach((el, i) => {
        if (!el) return
        const wobble = reduce ? 1 : 0.75 + 0.25 * Math.sin(t / 120 + i * 0.9)
        el.style.transform = `scaleY(${1 + level * 4.5 * SHAPE[i] * wobble})`
      })
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [phase, mood, c.level])

  if (phase === 'off') {
    if (!available) return null
    return (
      <button
        type="button"
        className="copilot-btn"
        onClick={() => {
          setMinimized(false)
          c.start()
        }}
        aria-label="Talk to your co-driver"
        title="Co-driver"
      >
        <Icon name="mic" size={22} />
      </button>
    )
  }

  const wave = (
    <span className="copilot-wave" aria-hidden>
      {SHAPE.map((_, i) => (
        <span key={i} ref={(el) => void (el && (dots.current[i] = el))} />
      ))}
    </span>
  )

  if (minimized && phase !== 'error') {
    return (
      <div className={`copilot-pill is-${phase}`} role="status" aria-live="polite">
        <button type="button" className="copilot-expand" onClick={() => setMinimized(false)} aria-label="Open the call">
          <span className={`cp-orb is-${phase === 'live' ? mood : 'connecting'}`} aria-hidden />
          {wave}
          <span className="sr-only">{statusText(phase, mood)}</span>
        </button>
        <button type="button" className="copilot-close" onClick={c.stop} aria-label="End the call">
          <Icon name="close" size={16} />
        </button>
      </div>
    )
  }

  const state = phase === 'live' ? mood : 'connecting'
  return (
    <section className={`copilot-panel is-${phase} is-${state}${c.muted ? ' is-muted' : ''}`} aria-label="Your co-driver">
      <header className="cp-head">
        <span className={`cp-orb is-${state}`} aria-hidden />
        <div className="cp-title">
          <b>Your co-driver</b>
          <span key={statusText(phase, mood)} className="cp-status">
            {statusText(phase, mood)}
          </span>
        </div>
        {phase !== 'error' && (
          <button type="button" className="cp-icon" onClick={() => setMinimized(true)} aria-label="Minimize the call">
            <Icon name="chevron" size={18} />
          </button>
        )}
        <button type="button" className="cp-icon" onClick={c.stop} aria-label="End the call">
          <Icon name="close" size={18} />
        </button>
      </header>

      {phase === 'error' ? (
        <div className="cp-error">
          <p>{c.error}</p>
          <button type="button" className="btn-primary" onClick={c.start}>
            <Icon name="replan" size={18} /> Call again
          </button>
        </div>
      ) : (
        <>
          {wave}
          <ol className="cp-captions" aria-label="Conversation">
            {phase === 'connecting' && <li className="cap is-placeholder">Connecting you to your co-driver…</li>}
            {phase === 'live' && c.captions.length === 0 && <li className="cap is-placeholder">Say hi, or tap a question below.</li>}
            {c.captions.map((line) => (
              <li key={line.id} className={`cap is-${line.who}${line.open ? ' is-open' : ''}`}>
                <span className="cap-who">{line.who === 'you' ? 'You' : 'Her'}</span>
                {line.text}
              </li>
            ))}
          </ol>

          <div className="cp-chips" role="group" aria-label="Ask her">
            {SUGGESTIONS.map((text) => (
              <button key={text} type="button" className="cp-chip" disabled={phase !== 'live'} onClick={() => c.ask(text)}>
                {text}
              </button>
            ))}
          </div>

          <footer className="cp-foot">
            <button type="button" className="cp-mute" aria-pressed={c.muted} onClick={c.toggleMute} disabled={phase !== 'live'}>
              <Icon name={c.muted ? 'micOff' : 'mic'} size={18} />
              {c.muted ? 'Unmute' : 'Mute'}
            </button>
            <span className="cp-hint">Hands-free. She never asks you to look at the screen.</span>
          </footer>
        </>
      )}
    </section>
  )
}
