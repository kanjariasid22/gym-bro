import type { ProgramDay, WorkoutSession } from './api'
import { localDateIso } from './planCalendar'

/**
 * Day status rules:
 * - complete: any session that calendar day with set_count >= 1
 * - skipped: past non-rest day with no such session
 * - rest: rest day (empty exercises / Rest label)
 * - upcoming: future day, or today without tracked sets yet
 */
export type DayStatus = 'complete' | 'skipped' | 'rest' | 'upcoming'

export type DayWithStatus = ProgramDay & {
  status: DayStatus
  sessions: WorkoutSession[]
}

function isRestDay(d: ProgramDay): boolean {
  return d.exercises.length === 0 || (d.label || '').toLowerCase() === 'rest'
}

function sessionLocalDate(session: WorkoutSession): string {
  return localDateIso(new Date(session.started_at))
}

export function attachDayStatuses(
  days: ProgramDay[],
  sessions: WorkoutSession[],
): DayWithStatus[] {
  const today = localDateIso()
  const byDate = new Map<string, WorkoutSession[]>()
  for (const s of sessions) {
    const key = sessionLocalDate(s)
    const list = byDate.get(key) ?? []
    list.push(s)
    byDate.set(key, list)
  }

  return days.map((d) => {
    const date = d.scheduled_date
    const daySessions = date ? byDate.get(date) ?? [] : []
    const tracked = daySessions.filter((s) => (s.set_count ?? 0) >= 1)
    const rest = isRestDay(d)

    let status: DayStatus
    if (rest) {
      status = 'rest'
    } else if (tracked.length > 0) {
      status = 'complete'
    } else if (!date || date >= today) {
      status = 'upcoming'
    } else {
      status = 'skipped'
    }

    return {
      ...d,
      status,
      // Prefer tracked sessions for expand; fall back to any that day
      sessions: tracked.length > 0 ? tracked : daySessions,
    }
  })
}
