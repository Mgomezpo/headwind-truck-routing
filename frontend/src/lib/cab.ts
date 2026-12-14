// Browser features that make the phone behave like an in-cab device:
// spoken alerts, a screen that stays on, and a chime.

export function speak(text: string): void {
  if (!('speechSynthesis' in window)) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'
  u.rate = 1
  window.speechSynthesis.speak(u)
}

export function stopSpeaking(): void {
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

let audio: AudioContext | null = null

/** Two short tones: noticeable over road noise, not alarming. */
export function chime(urgent = false): void {
  try {
    audio ??= new AudioContext()
    const ctx = audio
    const notes = urgent ? [880, 660, 880] : [660, 880]
    notes.forEach((f, i) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = f
      const t = ctx.currentTime + i * 0.18
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
      o.connect(g).connect(ctx.destination)
      o.start(t)
      o.stop(t + 0.17)
    })
  } catch {
    /* audio unavailable: the banner still shows */
  }
}

type Sentinel = { release: () => Promise<void> }

/** Keep the screen awake while driving. Returns a release function. */
export async function keepAwake(): Promise<() => void> {
  const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }
  if (!nav.wakeLock) return () => {}
  let sentinel: Sentinel | null = null
  const acquire = async () => {
    try {
      sentinel = await nav.wakeLock!.request('screen')
    } catch {
      sentinel = null
    }
  }
  await acquire()
  // The lock drops when the tab is hidden; take it back on return.
  const onVisible = () => {
    if (document.visibilityState === 'visible') void acquire()
  }
  document.addEventListener('visibilitychange', onVisible)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    void sentinel?.release()
  }
}
