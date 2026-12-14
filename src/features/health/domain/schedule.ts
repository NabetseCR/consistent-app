export const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

/** "08:00, 20:00 · every day" or "09:00 · Mon, Wed, Fri". */
export function scheduleText(times: readonly string[], days: readonly number[] | null): string {
  const when = days ? [...days].sort((a, b) => a - b).map((d) => weekdayNames.at(d) ?? '?').join(', ') : 'every day'
  return `${[...times].sort().join(', ')} · ${when}`
}
