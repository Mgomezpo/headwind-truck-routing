// The voice co-driver. One call to our server for a short-lived secret, then
// the browser talks to OpenAI Realtime directly over WebRTC.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, fetchCopilotSecret, type CopilotContext } from '../api/client'
import { setSpeaker } from '../lib/cab'
import { addHerDelta, addYou, closeHer, herEvent, moodFor, type Caption, type Mood } from './realtime'

const CALLS_URL = 'https://api.openai.com/v1/realtime/calls'
/** Quiet this long and she asks the driver something. */
const CHECK_IN_MS = 12 * 60 * 1000
/** Used only if the server does not say how long a call may run. */
const DEFAULT_MAX_CALL_S = 180

export type CopilotPhase = 'off' | 'connecting' | 'live' | 'error'

export interface Copilot {
  phase: CopilotPhase
  /** What she is doing now, while the call is live. */
  mood: Mood
  error: string | null
  /** 0..1, her voice or the driver's, for the waveform. Read in rAF, not render. */
  level: React.RefObject<number>
  captions: Caption[]
  muted: boolean
  start: () => void
  stop: () => void
  /** The driver taps a suggestion: say it to her as if spoken. */
  ask: (text: string) => void
  toggleMute: () => void
}

interface Call {
  pc: RTCPeerConnection
  dc: RTCDataChannel
  mic: MediaStream
  audio: HTMLAudioElement
  ctx: AudioContext
  raf: number
  checkIn: number
  limit: number
}

export function useCopilot(context: () => CopilotContext): Copilot {
  const [phase, setPhase] = useState<CopilotPhase>('off')
  const [mood, setMood] = useState<Mood>('listening')
  const [error, setError] = useState<string | null>(null)
  const [captions, setCaptions] = useState<Caption[]>([])
  const [muted, setMuted] = useState(false)
  const level = useRef(0)
  const call = useRef<Call | null>(null)
  const dcRef = useRef<RTCDataChannel | null>(null)
  const nextId = useRef(1)
  const contextRef = useRef(context)
  contextRef.current = context

  const hangUp = useCallback(() => {
    const c = call.current
    call.current = null
    dcRef.current = null
    setSpeaker(null)
    if (!c) return
    cancelAnimationFrame(c.raf)
    window.clearInterval(c.checkIn)
    window.clearTimeout(c.limit)
    c.dc.close()
    c.pc.close()
    c.mic.getTracks().forEach((t) => t.stop())
    c.audio.srcObject = null
    void c.ctx.close()
    level.current = 0
  }, [])

  const stop = useCallback(() => {
    hangUp()
    setError(null)
    setCaptions([])
    setMuted(false)
    setMood('listening')
    setPhase('off')
  }, [hangUp])

  const sendText = useCallback((text: string) => {
    const dc = dcRef.current
    if (!dc || dc.readyState !== 'open') return false
    dc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } }))
    dc.send(JSON.stringify({ type: 'response.create' }))
    return true
  }, [])

  const ask = useCallback(
    (text: string) => {
      if (!sendText(text)) return
      setCaptions((list) => addYou(list, nextId.current++, text))
    },
    [sendText],
  )

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m
      call.current?.mic.getAudioTracks().forEach((t) => (t.enabled = !next))
      return next
    })
  }, [])

  const start = useCallback(async () => {
    if (call.current) return
    setError(null)
    setCaptions([])
    setMood('listening')
    setMuted(false)
    setPhase('connecting')
    let mic: MediaStream | null = null
    try {
      const secret = await fetchCopilotSecret(contextRef.current())
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })

      const pc = new RTCPeerConnection()
      const audio = new Audio()
      audio.autoplay = true
      const ctx = new AudioContext()
      const meter = ctx.createAnalyser()
      meter.fftSize = 256
      ctx.createMediaStreamSource(mic).connect(meter)
      pc.ontrack = (e) => {
        audio.srcObject = e.streams[0]
        ctx.createMediaStreamSource(e.streams[0]).connect(meter)
      }
      pc.addTrack(mic.getAudioTracks()[0], mic)
      const dc = pc.createDataChannel('oai-events')

      const offer = await pc.createOffer()
      await pc.setLocalDescription(offer)
      const res = await fetch(CALLS_URL, {
        method: 'POST',
        body: offer.sdp,
        headers: { Authorization: `Bearer ${secret.value}`, 'Content-Type': 'application/sdp' },
      })
      if (!res.ok) throw new Error('The co-driver could not connect. Try again in a minute.')
      await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() })

      let lastTalk = Date.now()
      const send = (tag: string, text: string) => {
        if (!sendText(`[${tag}] ${text}`)) return false
        lastTalk = Date.now()
        return true
      }
      dc.addEventListener('open', () => dc.send(JSON.stringify({ type: 'response.create' })))
      dc.addEventListener('message', (e) => {
        const event = JSON.parse(e.data as string) as { type?: string; delta?: unknown }
        const type = event.type ?? ''
        const next = moodFor(type)
        if (type === 'input_audio_buffer.speech_started' || type === 'response.created') lastTalk = Date.now()
        if (next) setMood(next)
        const her = herEvent(type, event)
        if (her?.kind === 'delta') setCaptions((list) => addHerDelta(list, nextId.current++, her.text))
        if (her?.kind === 'done' || type === 'response.done') setCaptions((list) => closeHer(list))
      })
      pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          hangUp()
          setPhase((p) => (p === 'off' ? p : 'error'))
          setError((e) => e ?? 'The call dropped. Tap to call her again.')
        }
      })

      const samples = new Uint8Array(meter.frequencyBinCount)
      const tick = () => {
        meter.getByteTimeDomainData(samples)
        let peak = 0
        for (const s of samples) peak = Math.max(peak, Math.abs(s - 128))
        level.current = Math.min(1, peak / 64)
        if (call.current) call.current.raf = requestAnimationFrame(tick)
      }

      call.current = {
        pc,
        dc,
        mic,
        audio,
        ctx,
        raf: 0,
        checkIn: window.setInterval(() => {
          if (Date.now() - lastTalk > CHECK_IN_MS) send('CHECK IN', 'Ask the driver one short, friendly question.')
        }, 30_000),
        // Every call is paid by the minute: the server sets how long one may run.
        limit: window.setTimeout(() => {
          hangUp()
          setPhase('error')
          setError("Time's up for this call. Tap to talk to her again.")
        }, (secret.max_call_s || DEFAULT_MAX_CALL_S) * 1000),
      }
      dcRef.current = dc
      call.current.raf = requestAnimationFrame(tick)
      setSpeaker((text) => send('ROUTE UPDATE', text))
      setPhase('live')
    } catch (e) {
      mic?.getTracks().forEach((t) => t.stop())
      hangUp()
      setPhase('error')
      const err = e as Error
      setError(
        err.name === 'NotAllowedError'
          ? 'She needs the microphone. Allow it in the browser and try again.'
          : err instanceof ApiError || err.message
            ? err.message
            : 'The co-driver could not connect.',
      )
    }
  }, [hangUp, sendText])

  useEffect(() => hangUp, [hangUp])

  return {
    phase,
    mood,
    error,
    level,
    captions,
    muted,
    start: () => void start(),
    stop,
    ask,
    toggleMute,
  }
}
