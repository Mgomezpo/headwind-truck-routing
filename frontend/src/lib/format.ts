export function duration(hours: number): string {
  const total = Math.max(0, Math.round(hours * 60))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

export function miles(n: number): string {
  return `${Math.round(n).toLocaleString('en-US')} mi`
}

export function lb(n: number): string {
  return `${Math.round(n).toLocaleString('en-US')} lb`
}

/** "Mon 1:20 PM" in the viewer's own time zone. */
export function clock(iso: string | Date, withDay = true): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d.toLocaleString('en-US', {
    weekday: withDay ? 'short' : undefined,
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** Value for <input type="datetime-local"> in local time. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function shortPlace(label: string): string {
  return label.split(',').slice(0, 2).join(',').trim()
}
