import { describe, expect, it, vi } from 'vitest'

type V = { name: string; lang: string }

async function pick(voices: V[]) {
  vi.resetModules()
  vi.stubGlobal('window', {
    speechSynthesis: { getVoices: () => voices, addEventListener: () => {} },
  })
  const { alertVoice } = await import('./cab')
  return alertVoice()?.name ?? null
}

describe('alert voice', () => {
  it('prefers a natural US English female voice', async () => {
    expect(
      await pick([
        { name: 'Microsoft Helena - Spanish (Spain)', lang: 'es-ES' },
        { name: 'Microsoft David - English (United States)', lang: 'en-US' },
        { name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
        { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US' },
      ]),
    ).toBe('Microsoft Aria Online (Natural) - English (United States)')
  })

  it('takes Google US English in Chrome', async () => {
    expect(await pick([{ name: 'Google español', lang: 'es-ES' }, { name: 'Google US English', lang: 'en-US' }])).toBe(
      'Google US English',
    )
  })

  it('skips male voices when a female one exists', async () => {
    expect(
      await pick([
        { name: 'Microsoft Mark - English (United States)', lang: 'en-US' },
        { name: 'Microsoft Hazel - English (United Kingdom)', lang: 'en-GB' },
      ]),
    ).toBe('Microsoft Hazel - English (United Kingdom)')
  })

  it('stays silent rather than read English with a Spanish voice', async () => {
    expect(await pick([{ name: 'Microsoft Helena - Spanish (Spain)', lang: 'es-ES' }])).toBeNull()
  })
})
