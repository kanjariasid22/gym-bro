import type { Program, ProgramDay } from './api'

/** Match backend MAX_PROGRAM_SPAN_DAYS. */
const MAX_PROGRAM_SPAN_DAYS = 180

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Local calendar YYYY-MM-DD (not UTC). */
export function localDateIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00`)
  d.setDate(d.getDate() + days)
  return localDateIso(d)
}

function todayIso(): string {
  return localDateIso()
}

function daysBetween(startIso: string, endIso: string): number {
  const a = new Date(`${startIso}T12:00:00`).getTime()
  const b = new Date(`${endIso}T12:00:00`).getTime()
  return Math.round((b - a) / 86_400_000)
}

function clampEnd(start: string, end: string): string {
  if (end < start) return start
  const maxEnd = addDays(start, MAX_PROGRAM_SPAN_DAYS - 1)
  return end > maxEnd ? maxEnd : end
}

function eachDate(start: string, end: string): string[] {
  const capped = clampEnd(start, end)
  const out: string[] = []
  let cur = start
  while (cur <= capped) {
    out.push(cur)
    cur = addDays(cur, 1)
  }
  return out
}

function weekday(iso: string): number {
  // Mon=0 .. Sun=6 to match Python date.weekday()
  const js = new Date(`${iso}T12:00:00`).getDay()
  return js === 0 ? 6 : js - 1
}

/** Sparse gappy slots in 0..6 (e.g. 0 and 3). Dense 1..n / 0..6 rotate instead. */
function isSparseWeekdayTemplate(indices: number[]): boolean {
  if (!indices.length) return false
  if (indices.some((i) => i < 0 || i > 6)) return false
  const unique = [...new Set(indices)].sort((a, b) => a - b)
  const span = unique[unique.length - 1] - unique[0]
  return span >= unique.length
}

/** Expand undated template days into a calendar list for Plan UI. */
export function materializeCalendarDays(program: Program): ProgramDay[] {
  const days = program.days
  if (!days.length) return []

  if (days.every((d) => d.scheduled_date)) {
    const byDate = new Map(days.map((d) => [d.scheduled_date as string, d]))
    const start = [...byDate.keys()].sort()[0]
    const end = clampEnd(
      start,
      program.end_date && program.end_date > start
        ? program.end_date
        : [...byDate.keys()].sort().at(-1)!,
    )
    return eachDate(start, end).map((date, i) => {
      const existing = byDate.get(date)
      if (existing) {
        return { ...existing, day_index: i + 1, scheduled_date: date }
      }
      return {
        day_index: i + 1,
        label: 'Rest',
        scheduled_date: date,
        exercises: [],
      }
    })
  }

  const origin = program.created_at
    ? localDateIso(new Date(program.created_at))
    : todayIso()
  const today = todayIso()
  // Active: show from today forward, but rotate from created_at so the cycle advances.
  // Archived: show the full window from creation.
  const start = program.status === 'archived' ? origin : today < origin ? origin : today
  const end = clampEnd(
    start,
    program.end_date && program.end_date >= start
      ? program.end_date
      : addDays(start, Math.max(0, days.length - 1)),
  )

  const templates = [...days].sort((a, b) => a.day_index - b.day_index)
  const indices = templates.map((d) => d.day_index)
  const useWeekly = isSparseWeekdayTemplate(indices)
  const rotationOffset = Math.max(0, daysBetween(origin, start))

  if (useWeekly) {
    const slots = new Map(templates.map((d) => [d.day_index, d]))
    return eachDate(start, end).map((date, i) => {
      const t = slots.get(weekday(date))
      if (!t || t.exercises.length === 0) {
        return {
          day_index: i + 1,
          label: t?.label || 'Rest',
          scheduled_date: date,
          exercises: [],
        }
      }
      return {
        day_index: i + 1,
        label: t.label || `Day ${t.day_index}`,
        scheduled_date: date,
        exercises: t.exercises,
      }
    })
  }

  return eachDate(start, end).map((date, i) => {
    const t = templates[(rotationOffset + i) % templates.length]
    const rest = t.exercises.length === 0
    return {
      day_index: i + 1,
      label: t.label || (rest ? 'Rest' : `Day ${t.day_index}`),
      scheduled_date: date,
      exercises: rest ? [] : t.exercises,
    }
  })
}

export function formatPlanDayHeading(dateIso: string): string {
  const d = new Date(`${dateIso}T12:00:00`)
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

export function isToday(dateIso: string | null | undefined): boolean {
  return Boolean(dateIso && dateIso === todayIso())
}
