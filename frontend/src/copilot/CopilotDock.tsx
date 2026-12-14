import { useEffect, useRef } from 'react'
import { Icon } from '../ui/Icon'
import { tripFacts } from './facts'
import { useCopilot } from './useCopilot'

const DOTS = 13
// Taller in the middle, like a voice memo.
const SHAPE = Array.from({ length: DOTS }, (_, i) => 0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / DOTS))

/**
 * A small button in the bottom-right corner. Tapped, it becomes a dark pill
 * that listens and talks back, like a dictation tool.
 */
export function CopilotDock() {
  const c = useCopilot(() => tripFacts.current)
  const dots = useRef<HTMLSpanElement[]>([])

  useEffect(() => {
    if (c.phase !== 'live' && c.phase !== 'connecting') return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    const draw = (t: number) => {
      const level = c.phase === 'live' ? c.level.current : 0.25 + 0.2 * Math.sin(t / 260)
      dots.current.forEach((el, i) => {
        if (!el) return
        const wobble = reduce ? 1 : 0.75 + 0.25 * Math.sin(t / 120 + i * 0.9)
        el.style.transform = `scaleY(${1 + level * 4.5 * SHAPE[i] * wobble})`
      })
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [c.phase, c.level])

  if (c.phase === 'off') {
    return (
      <button type="button" className="copilot-btn" onClick={c.start} aria-label="Talk to your co-driver" title="Co-driver">
        <Icon name="mic" size={22} />
      </button>
    )
  }

  return (
    <div className={`copilot-pill is-${c.phase}`} role="status" aria-live="polite">
      {c.phase === 'error' ? (
        <button type="button" className="copilot-msg" onClick={c.start}>
          {c.error}
        </button>
      ) : (
        <>
          <span className="copilot-dot" aria-hidden />
          <span className="copilot-wave" aria-hidden>
            {SHAPE.map((_, i) => (
              <span key={i} ref={(el) => void (el && (dots.current[i] = el))} />
            ))}
          </span>
          <span className="sr-only">{c.phase === 'live' ? 'Co-driver is listening' : 'Calling your co-driver'}</span>
        </>
      )}
      <button type="button" className="copilot-close" onClick={c.stop} aria-label="End the call">
        <Icon name="close" size={16} />
      </button>
    </div>
  )
}
