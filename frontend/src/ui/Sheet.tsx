import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export type Snap = 'peek' | 'half' | 'full'

const PHONE = '(max-width: 900px)'

/** True on phones and portrait tablets, where the panel becomes a bottom sheet. */
export function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches)
  useEffect(() => {
    const mq = window.matchMedia(PHONE)
    const on = () => setPhone(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

interface Props {
  snap: Snap
  onSnap: (s: Snap) => void
  className?: string
  label: string
  /** Wide screens: the side panel is folded away. */
  hidden?: boolean
  children: ReactNode
}

const HANDLE = 28

/**
 * Phones: a bottom sheet over the map with three heights, like Google Maps.
 * The short height ends at the element marked `data-peek-end`. Wide screens:
 * a plain side panel.
 */
export function Sheet({ snap, onSnap, className = '', label, hidden, children }: Props) {
  const phone = usePhone()
  const el = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [vh, setVh] = useState(() => window.innerHeight)
  const [peek, setPeek] = useState(180)

  useEffect(() => {
    const on = () => setVh(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])

  // The short height follows the content above the peek marker.
  useLayoutEffect(() => {
    const b = body.current
    if (!phone || !b) return
    const measure = () => {
      const end = b.querySelector<HTMLElement>('[data-peek-end]')
      setPeek(end ? Math.round(HANDLE + end.offsetTop + 4) : 180)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(b)
    Array.from(b.children).forEach((c) => ro.observe(c))
    return () => ro.disconnect()
  })

  const full = Math.max(peek, vh - 56)
  const heights: Record<Snap, number> = {
    peek: Math.min(peek, full),
    half: Math.min(full, Math.max(peek, Math.round(vh * 0.5))),
    full,
  }
  const height = heights[snap]

  // Floating buttons (co-driver, zoom) sit just above the sheet.
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--sheet-h', phone ? `${Math.min(height, heights.half)}px` : '0px')
    root.dataset.sheet = phone ? snap : 'side'
    return () => {
      root.style.removeProperty('--sheet-h')
      delete root.dataset.sheet
    }
  }, [phone, height, snap, heights.half])

  // Drag by the handle; let go and it settles on the nearest height.
  const drag = useRef<{ y: number; h: number } | null>(null)
  function down(e: React.PointerEvent) {
    drag.current = { y: e.clientY, h: height }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    el.current?.classList.add('is-dragging')
  }
  function move(e: React.PointerEvent) {
    const d = drag.current
    if (!d || !el.current) return
    const h = Math.max(72, Math.min(full, d.h - (e.clientY - d.y)))
    el.current.style.height = `${h}px`
  }
  function up(e: React.PointerEvent) {
    const d = drag.current
    drag.current = null
    if (!d || !el.current) return
    el.current.classList.remove('is-dragging')
    el.current.style.height = ''
    const moved = d.y - e.clientY
    if (Math.abs(moved) < 6) {
      onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'peek')
      return
    }
    const h = d.h + moved
    const nearest = (['peek', 'half', 'full'] as Snap[]).reduce((a, b) =>
      Math.abs(heights[a] - h) <= Math.abs(heights[b] - h) ? a : b,
    )
    onSnap(nearest)
  }

  return (
    <aside
      ref={el}
      className={`sheet ${className}${phone ? ' is-bottom' : ' is-side'} is-${snap}`}
      aria-label={label}
      style={phone ? { height } : undefined}
      inert={hidden}
    >
      {phone && (
        <div
          className="sheet-handle"
          role="button"
          tabIndex={0}
          aria-label={snap === 'full' ? 'Lower the panel' : 'Raise the panel'}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSnap(snap === 'full' ? 'peek' : snap === 'peek' ? 'half' : 'full')
            }
          }}
        >
          <span />
        </div>
      )}
      <div ref={body} className="sheet-body">
        {children}
      </div>
    </aside>
  )
}
