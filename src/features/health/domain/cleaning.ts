/**
 * When a cleaning that already happened on `day` (YYYY-MM-DD, local) is
 * stored: the start of that local day. dental_status only counts cleanings
 * already done (starts_at <= now), so a later hour would hide one logged for
 * today until that hour passed.
 */
export const loggedCleaningStartsAt = (day: string) => new Date(`${day}T00:00`).toISOString()
