import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { api, type Program } from '../api'
import { AppNav } from '../components/AppNav'
import { PlanDayList } from '../components/PlanDayList'

export function PlanDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const programId = Number(id)
  const [program, setProgram] = useState<Program | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!Number.isFinite(programId)) return
    void (async () => {
      try {
        setProgram(await api.getProgramById(programId))
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load plan')
      }
    })()
  }, [programId])

  if (program?.status === 'active') {
    return <Navigate to="/plan" replace />
  }

  return (
    <div className="shell">
      <AppNav />
      <main className="history plan-page">
        <div className="plan-header">
          <h1>Plan #{programId}</h1>
          <button
            type="button"
            className="secondary"
            onClick={() => navigate('/plan?tab=history')}
          >
            ← Plan history
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {!program && !error && <p className="muted">Loading…</p>}
        {program && (
          <>
            <div className="plan-meta">
              <span className={`status ${program.status}`}>{program.status}</span>
              <p className="muted">Read-only archived plan</p>
              <p>
                <strong>Goals:</strong> {program.goals || '—'}
              </p>
              <p>
                <strong>End date:</strong> {program.end_date || '—'}
              </p>
              {program.notes && (
                <p>
                  <strong>Notes:</strong> {program.notes}
                </p>
              )}
              {program.archived_at && (
                <p className="muted">
                  Archived {new Date(program.archived_at).toLocaleString()}
                </p>
              )}
            </div>
            <PlanDayList key={program.id} program={program} />
          </>
        )}
      </main>
    </div>
  )
}
