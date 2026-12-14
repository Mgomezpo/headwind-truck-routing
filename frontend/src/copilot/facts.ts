import type { CopilotContext } from '../api/client'

/**
 * What the co-driver is allowed to say about the trip. Each screen keeps it
 * current; the call reads it when it starts, and live alerts reach her as
 * route updates after that.
 */
export const tripFacts: { current: CopilotContext } = {
  current: { origin: 'unknown', destination: 'unknown', route: 'no route planned yet' },
}
