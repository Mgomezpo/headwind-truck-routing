// Browser features that make the phone behave like an in-cab device:
// spoken alerts, a screen that stays on, and a chime.

// A young American woman's voice, best first: neural/online voices sound
// natural; the older system voices are the fallback.
const PREFERRED = [
  /Aria.*Natural|Jenny.*Natural|Ava.*Natural|Emma.*Natural|Michelle.*Natural/i,
  /Google US English/i,
  /Samantha|Allison|Ava|Susan|Joanna|Salli|Aria|Jenny|Zira/i,
]
const MALE = /David|Mark|Guy|Andrew|Brian|Christopher|Eric|Roger|Steffan|Alex|Daniel|Fred|Tom|Aaron|Arthur|Male/i

let chosen: SpeechSynthesisVoice | null | undefined

/** The English voice alerts use, or null when the device has none. */
export function alertVoice(): SpeechSynthesisVoice | null {
  if (!('speechSynthesis' in window)) return null
  if (chosen !== undefined) return chosen
  const voices = window.speechSynthesis.getVoices()
  if (!voices.length) return null // not loaded yet; try again next time
  const us = voices.filter((v) => v.lang.replace('_', '-').toLowerCase() === 'en-us')
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith('en'))
  chosen =
    PREFERRED.map((re) => us.find((v) => re.test(v.name))).find(Boolean) ??
    us.find((v) => !MALE.test(v.name)) ??
    en.find((v) => !MALE.test(v.name)) ??
    en[0] ??
    null
  return chosen
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    chosen = undefined
    alertVoice()
  })
}

// While the co-driver is on a call, alerts go to her instead of the device voice.
let speaker: ((text: string) => boolean) | null = null

export function setSpeaker(fn: ((text: string) => boolean) | null): void {
  speaker = fn
}

export function speak(text: string): void {
  if (!text) return
  if (speaker?.(text)) return
  if (!('speechSynthesis' in window)) return
  const voice = alertVoice()
  // With no English voice, a Spanish or French voice reading English is worse
  // than silence: the chime and the banner carry the alert instead.
  if (!voice) return
  window.speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice
  u.lang = voice.lang
  u.rate = 1.02
  u.pitch = 1.1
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
