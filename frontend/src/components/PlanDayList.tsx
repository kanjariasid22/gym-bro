import { useEffect, useRef, useState } from 'react'
import type { Program, ProgramDay } from '../api'
import { formatPlanDayHeading, isToday, materializeCalendarDays } from '../planCalendar'

function dayKey(d: ProgramDay, index: number): string {
  return d.scheduled_date || `idx-${d.day_index}-${index}`
}

function isRest(d: ProgramDay): boolean {
  return d.exercises.length === 0 || (d.label || '').toLowerCase() === 'rest'
}

export function PlanDayList({ program }: { program: Program }) {
  const days = materializeCalendarDays(program)
  const todayRef = useRef<HTMLLIElement | null>(null)
  const [open, setOpen] = useState<Set<string>>(() => {
    const idx = days.findIndex((d) => isToday(d.scheduled_date))
    return idx >= 0 ? new Set([dayKey(days[idx], idx)]) : new Set()
  })

  useEffect(() => {
    todayRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [program.id])

  function toggle(key: string) {
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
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
        const rest = isRest(d)
        const today = isToday(d.scheduled_date)
        const title = d.scheduled_date
          ? formatPlanDayHeading(d.scheduled_date)
          : `Day ${d.day_index}`
        const label = d.label?.trim() || (rest ? 'Rest' : 'Workout')

        return (
          <li
            key={key}
            ref={today ? todayRef : undefined}
            className={[
              'plan-day-acc-item',
              today ? 'is-today' : '',
              rest ? 'is-rest' : '',
              expanded ? 'is-open' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <button
              type="button"
              className="plan-day-acc-trigger"
              aria-expanded={expanded}
              onClick={() => toggle(key)}
            >
              <span className="plan-day-acc-title">
                <span className="plan-day-acc-date">{title}</span>
                {today && <span className="plan-day-pill">Today</span>}
                <span className="plan-day-acc-label">{label}</span>
              </span>
              <span className="plan-day-acc-meta">
                {rest ? 'Rest' : `${d.exercises.length} ex`}
                <span className="plan-day-chevron" aria-hidden="true">
                  {expanded ? '▾' : '▸'}
                </span>
              </span>
            </button>
            {expanded && (
              <div className="plan-day-acc-panel">
                {rest ? (
                  <p className="muted">Rest day — no exercises scheduled.</p>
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
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
