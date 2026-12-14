/**
 * The zone to save on the profile, or null to leave it. Streaks count "today"
 * in profiles.timezone, which starts as 'UTC'; until it is set, an evening
 * study in Costa Rica would land on tomorrow. Only the default is replaced, so
 * a zone the owner chose is never overwritten by whichever device they use.
 */
export function timezoneToAdopt(current: string, device: string | undefined): string | null {
  if (current !== 'UTC' || !device || device === 'UTC') return null
  return device
}
