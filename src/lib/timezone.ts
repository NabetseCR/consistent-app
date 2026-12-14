import type { SupabaseClient } from '@supabase/supabase-js'
import { check } from './check'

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

/** Saves the device's zone on the profile while it is still the UTC default. Every "today" (streaks, habits, doses) depends on it. */
export async function adoptDeviceTimezone(db: SupabaseClient, device: string | undefined) {
  const profile = check<{ owner_id: string; timezone: string }>(await db.from('profiles').select('owner_id, timezone').single())
  const adopt = timezoneToAdopt(profile.timezone, device)
  if (adopt) check(await db.from('profiles').update({ timezone: adopt }).eq('owner_id', profile.owner_id))
}
