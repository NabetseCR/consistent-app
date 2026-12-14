/** The lead times offered in the form, in minutes. The database accepts 5 minutes to 30 days. */
export const reminderOptions = [
  { minutes: 10080, label: '1 week' },
  { minutes: 1440, label: '1 day' },
  { minutes: 60, label: '1 hour' },
] as const

const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function leadText(minutes: number): string {
  if (minutes % 10080 === 0) return unit(minutes / 10080, 'week')
  if (minutes % 1440 === 0) return unit(minutes / 1440, 'day')
  if (minutes % 60 === 0) return unit(minutes / 60, 'hour')
  return `${minutes} min`
}

/** "Reminders 1 day and 1 hour before", longest lead first. */
export function remindersText(minutes: readonly number[]): string {
  if (minutes.length === 0) return 'No reminders'
  const parts = [...minutes].sort((a, b) => b - a).map(leadText)
  return `Reminders ${new Intl.ListFormat('en', { type: 'conjunction' }).format(parts)} before`
}
