// Pure helpers for the co-driver's Realtime event stream and its captions.
// Kept apart from the WebRTC hook so they can be tested without a microphone.

/** What the co-driver is doing right now, as the call reports it. */
export type Mood = 'listening' | 'thinking' | 'speaking'

export interface Caption {
  id: number
  who: 'you' | 'her'
  text: string
  /** True while she is still saying this line. */
  open: boolean
}

export const MAX_CAPTIONS = 4

const SPEAKING = new Set(['response.output_audio.delta', 'response.audio.delta'])
const HER_DELTA = new Set(['response.output_audio_transcript.delta', 'response.audio_transcript.delta'])
const HER_DONE = new Set(['response.output_audio_transcript.done', 'response.audio_transcript.done'])

/** The mood a Realtime event implies, or null when the event says nothing about it. */
export function moodFor(type: string): Mood | null {
  if (type === 'input_audio_buffer.speech_started') return 'listening'
  if (type === 'response.created') return 'thinking'
  if (SPEAKING.has(type)) return 'speaking'
  if (type === 'response.done') return 'listening'
  return null
}

/** Her words, as they arrive: a delta, or the end of her line. */
export function herEvent(type: string, data: { delta?: unknown }): { kind: 'delta'; text: string } | { kind: 'done' } | null {
  if (HER_DELTA.has(type) && typeof data.delta === 'string') return { kind: 'delta', text: data.delta }
  if (HER_DONE.has(type)) return { kind: 'done' }
  return null
}

/** Add a driver line (a tapped suggestion) and close whatever she was saying. */
export function addYou(list: Caption[], id: number, text: string): Caption[] {
  return trim([...closeHer(list), { id, who: 'you', text, open: false }])
}

/** Append a piece of her line, starting a new caption when the last one is closed. */
export function addHerDelta(list: Caption[], id: number, text: string): Caption[] {
  const last = list[list.length - 1]
  if (last && last.who === 'her' && last.open) {
    return [...list.slice(0, -1), { ...last, text: last.text + text }]
  }
  return trim([...list, { id, who: 'her', text, open: true }])
}

/** Her line is finished: mark it closed. */
export function closeHer(list: Caption[]): Caption[] {
  const last = list[list.length - 1]
  if (!last || last.who !== 'her' || !last.open) return list
  return [...list.slice(0, -1), { ...last, open: false }]
}

function trim(list: Caption[]): Caption[] {
  return list.length > MAX_CAPTIONS ? list.slice(list.length - MAX_CAPTIONS) : list
}
