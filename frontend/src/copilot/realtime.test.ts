import { describe, expect, it } from 'vitest'
import { addHerDelta, addYou, closeHer, herEvent, moodFor, MAX_CAPTIONS, type Caption } from './realtime'

describe('moodFor', () => {
  it('maps the Realtime events that change how she sounds', () => {
    expect(moodFor('input_audio_buffer.speech_started')).toBe('listening')
    expect(moodFor('response.created')).toBe('thinking')
    expect(moodFor('response.output_audio.delta')).toBe('speaking')
    expect(moodFor('response.audio.delta')).toBe('speaking')
    expect(moodFor('response.done')).toBe('listening')
  })

  it('ignores events that say nothing about the mood', () => {
    expect(moodFor('session.updated')).toBeNull()
    expect(moodFor('response.output_audio_transcript.delta')).toBeNull()
  })
})

describe('herEvent', () => {
  it('reads transcript deltas in both API generations', () => {
    expect(herEvent('response.output_audio_transcript.delta', { delta: 'Hi' })).toEqual({ kind: 'delta', text: 'Hi' })
    expect(herEvent('response.audio_transcript.delta', { delta: 'there' })).toEqual({ kind: 'delta', text: 'there' })
  })

  it('knows when her line ends and ignores a delta without text', () => {
    expect(herEvent('response.output_audio_transcript.done', {})).toEqual({ kind: 'done' })
    expect(herEvent('response.output_audio_transcript.delta', {})).toBeNull()
  })
})

describe('captions', () => {
  it('joins her deltas into one open line', () => {
    let list: Caption[] = []
    list = addHerDelta(list, 1, 'Morning, ')
    list = addHerDelta(list, 2, 'how are you?')
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ who: 'her', text: 'Morning, how are you?', open: true })
  })

  it('starts a new line after she finishes, and after the driver speaks', () => {
    let list = addHerDelta([], 1, 'One.')
    list = closeHer(list)
    list = addHerDelta(list, 2, 'Two.')
    expect(list.map((c) => c.text)).toEqual(['One.', 'Two.'])

    list = addYou(list, 3, 'Where do I stop?')
    list = addHerDelta(list, 4, 'Rifle Rest Area.')
    expect(list.map((c) => c.who)).toEqual(['her', 'her', 'you', 'her'])
    expect(list[1].open).toBe(false)
  })

  it('keeps only the latest lines', () => {
    let list: Caption[] = []
    for (let i = 0; i < MAX_CAPTIONS + 3; i++) list = addYou(list, i, `line ${i}`)
    expect(list).toHaveLength(MAX_CAPTIONS)
    expect(list[0].text).toBe(`line ${3}`)
  })
})
