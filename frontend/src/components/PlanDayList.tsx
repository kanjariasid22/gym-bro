import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type Program, type SetLog, type WorkoutSession } from '../api'
import { formatPlanDayHeading, isToday, materializeCalendarDays } from '../planCalendar'
import { attachDayStatuses, type DayStatus, type DayWithStatus } from '../planDayStatus'

function dayKey(d: DayWithStatus, index: number): string {
  return d.scheduled_date || `idx-${d.day_index}-${index}`
}

function statusLabel(status: DayStatus): string | null {
  if (status === 'upcoming') return null
  return status
}

export function PlanDayList({
  program,
  sessions = [],
}: {
  program: Program
  sessions?: WorkoutSession[]
}) {
  const days = attachDayStatuses(materializeCalendarDays(program), sessions)
  const todayRef = useRef<HTMLLIElement | null>(null)
  const [open, setOpen] = useState<Set<string>>(() => {
    const idx = days.findIndex((d) => isToday(d.scheduled_date))
    return idx >= 0 ? new Set([dayKey(days[idx], idx)]) : new Set()
  })
  // Cache set logs fetched on expand (session id -> sets)
  const [setsBySession, setSetsBySession] = useState<Record<number, SetLog[]>>({})
  const [loadingSets, setLoadingSets] = useState<Record<number, boolean>>({})

  useEffect(() => {
    todayRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [program.id])

  async function ensureSessionSets(sessionId: number) {
    if (setsBySession[sessionId] || loadingSets[sessionId]) return
    setLoadingSets((prev) => ({ ...prev, [sessionId]: true }))
    try {
      const detail = await api.getSession(sessionId)
      setSetsBySession((prev) => ({ ...prev, [sessionId]: detail.set_logs }))
    } catch {
      setSetsBySession((prev) => ({ ...prev, [sessionId]: [] }))
    } finally {
      setLoadingSets((prev) => ({ ...prev, [sessionId]: false }))
    }
  }

  function toggle(key: string, day: DayWithStatus) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else {
        next.add(key)
        if (day.status === 'complete') {
          for (const s of day.sessions) void ensureSessionSets(s.id)
        }
      }
      return next
    })
  }

  if (days.length === 0) {
    return <p className="muted">No days in this plan yet.</p>
  }

  return (
    <ul className="plan-day-accordion">
      {days.map((d, i) => {
        const key = dayKey(d, i)
        const expanded = open.has(key)
        const today = isToday(d.scheduled_date)
        const title = d.scheduled_date
          ? formatPlanDayHeading(d.scheduled_date)
          : `Day ${d.day_index}`
        const label = d.label?.trim() || (d.status === 'rest' ? 'Rest' : 'Workout')
        const badge = statusLabel(d.status)

        return (
          <li
            key={key}
            ref={today ? todayRef : undefined}
            className={[
              'plan-day-acc-item',
              today ? 'is-today' : '',
              d.status === 'rest' ? 'is-rest' : '',
              d.status === 'complete' ? 'is-complete' : '',
              d.status === 'skipped' ? 'is-skipped' : '',
              expanded ? 'is-open' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <button
              type="button"
              className="plan-day-acc-trigger"
              aria-expanded={expanded}
              onClick={() => toggle(key, d)}
            >
              <span className="plan-day-acc-title">
                <span className="plan-day-acc-date">{title}</span>
                {today && <span className="plan-day-pill">Today</span>}
                {badge && (
                  <span className={`plan-day-status ${d.status}`}>{badge}</span>
                )}
                <span className="plan-day-acc-label">{label}</span>
              </span>
              <span className="plan-day-acc-meta">
                {d.status === 'rest'
                  ? 'Rest'
                  : d.status === 'complete'
                    ? 'Tracked'
                    : `${d.exercises.length} ex`}
                <span className="plan-day-chevron" aria-hidden="true">
                  {expanded ? '▾' : '▸'}
                </span>
              </span>
            </button>
            {expanded && (
              <div className="plan-day-acc-panel">
                {d.status === 'rest' ? (
                  <p className="muted">Rest day — no exercises scheduled.</p>
                ) : (
                  <>
                    <p className="plan-day-section-label">Planned</p>
                    {d.exercises.length === 0 ? (
                      <p className="muted">No planned exercises.</p>
                    ) : (
                      <ul className="set-list">
                        {d.exercises.map((e) => (
                          <li key={e.id ?? `${e.canonical_name}-${e.order_index}-${e.raw_name}`}>
                            <strong>{e.canonical_name || e.raw_name}</strong>
                            {e.target_sets != null || e.target_reps
                              ? ` · ${e.target_sets ?? '?'}×${e.target_reps ?? '?'}`
                              : ''}
                            {e.notes ? ` — ${e.notes}` : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                    {d.status === 'complete' && (
                      <>
                        <p className="plan-day-section-label">Tracked</p>
                        {d.sessions.map((s) => {
                          const logs = setsBySession[s.id]
                          const loading = loadingSets[s.id]
                          return (
                            <div key={s.id} className="plan-day-tracked">
                              {loading && <p className="muted">Loading sets…</p>}
                              {!loading && logs && logs.length === 0 && (
                                <p className="muted">No sets found.</p>
                              )}
                              {!loading && logs && logs.length > 0 && (
                                <ul className="set-list">
                                  {logs.map((log) => (
                                    <li key={log.id}>
                                      <strong>{log.canonical_name}</strong>
                                      {` · set ${log.set_index}: ${log.weight}${log.unit} × ${log.reps}`}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <Link className="btn-back" to={`/history/${s.id}`}>
                                Open session
                              </Link>
                            </div>
                          )
                        })}
                      </>
                    )}
                    {d.status === 'skipped' && (
                      <p className="muted">Skipped — no workout tracked this day.</p>
                    )}
                  </>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
